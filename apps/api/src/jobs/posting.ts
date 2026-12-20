import { BadRequestException } from "@nestjs/common";
import { Parser } from "htmlparser2";
// cspell:ignore onopentag onclosetag ontext
import { parse } from "ipaddr.js";
import { lookup } from "node:dns";
import { get as http, type IncomingMessage } from "node:http";
import { get as https } from "node:https";
import { isIP } from "node:net";
import { z } from "zod";

const ignored = new Set([
  "head",
  "style",
  "script",
  "nav",
  "footer",
  "svg",
  "noscript",
  "form",
  "template",
]);
const blocks = new Set([
  "li",
  "div",
  "p",
  "br",
  "h1",
  "h2",
  "h3",
  "h4",
  "section",
  "tr",
  "ul",
  "ol",
  "hr",
]);
const jobMarkup = z.object({
  "@type": z.literal("JobPosting"),
  title: z.string().nullish(),
  hiringOrganization: z
    .union([z.string(), z.object({ name: z.string() })])
    .nullish(),
  description: z.string().nullish(),
});

function structuredDescription(json: string) {
  try {
    const parsed: unknown = JSON.parse(json);
    const graph = z
      .object({ "@graph": z.array(z.unknown()) })
      .safeParse(parsed);
    const items: unknown[] = graph.success
      ? graph.data["@graph"]
      : Array.isArray(parsed)
        ? parsed
        : [parsed];
    const postings = items.flatMap((item) => {
      const result = jobMarkup.safeParse(item);
      return result.success ? [result.data] : [];
    });
    if (postings.length === 1) return postings[0];
  } catch {
    /* Invalid metadata can still have a readable page. */
  }
}

const cleanField = (value?: string | null) => {
  const text = value?.replace(/\s+/gu, " ").trim();
  return text && text.length <= 200 ? text : undefined;
};
export function postingDetails(html: string, readMetadata = true) {
  let skip = 0,
    text = "",
    metadata: string | undefined;
  const postings: z.infer<typeof jobMarkup>[] = [];
  const boardLogos = new Set<string>();
  let title = "",
    heading = "",
    inTitle = false,
    inHeading = false,
    hasDescription = false,
    bodyDepth = 0,
    body = "";
  const parser = new Parser({
    onopentag(name, attributes) {
      // Greenhouse sometimes serves a placeholder page title. Only use the
      // employer logo from the board header, never images in the job text.
      if (
        !skip &&
        !heading &&
        !bodyDepth &&
        name === "img" &&
        attributes.src?.startsWith(
          "https://recruiting.cdn.greenhouse.io/external_greenhouse_job_boards/logos/",
        )
      ) {
        const employer = cleanField(
          attributes.alt?.match(/^(.+)\s+logo$/iu)?.[1],
        );
        if (employer) boardLogos.add(employer);
      }
      if (name === "title") inTitle = true;
      if (name === "h1" && !skip && !heading) inHeading = true;
      if (
        bodyDepth ||
        (!skip && attributes.class?.split(/\s+/u).includes("job__description"))
      ) {
        hasDescription = true;
        bodyDepth++;
      }
      if (
        readMetadata &&
        name === "script" &&
        attributes.type?.toLowerCase() === "application/ld+json"
      )
        metadata = "";
      if (ignored.has(name)) skip++;
      if (!skip && blocks.has(name)) {
        text += "\n";
        if (bodyDepth) body += "\n";
      }
    },
    onclosetag(name) {
      if (name === "title") inTitle = false;
      if (name === "h1") inHeading = false;
      if (name === "script" && metadata !== undefined) {
        const value = structuredDescription(metadata);
        if (value) postings.push(value);
        metadata = undefined;
      }
      if (ignored.has(name)) skip--;
      if (!skip && blocks.has(name)) {
        text += "\n";
        if (bodyDepth) body += "\n";
      }
      if (bodyDepth) bodyDepth--;
    },
    ontext(chunk) {
      if (inTitle) title += chunk;
      if (inHeading && !skip) heading += chunk;
      if (bodyDepth && !skip) body += chunk;
      if (metadata !== undefined) metadata += chunk;
      if (!skip) text += chunk;
    },
  });
  parser.end(html);
  const markup = postings.length === 1 ? postings[0] : undefined;
  const org = markup?.hiringOrganization;
  const pair = title
    .trim()
    .match(
      /^(?:Job Application for )?(.+?) at (.+?)(?:\s+[|–-]\s+Careers)?$/iu,
    );
  const role =
    cleanField(markup?.title) ?? cleanField(pair?.[1]) ?? cleanField(heading);
  const company =
    cleanField(typeof org === "string" ? org : org?.name) ??
    cleanField(pair?.[2]) ??
    (boardLogos.size === 1 ? boardLogos.values().next().value : undefined);
  const extracted = markup?.description
    ? postingText(markup.description, false)
    : "";
  const dedicated = hasDescription || markup?.description != null;
  const content = (dedicated ? body : text)
    .split("\n")
    .map((line) => line.replace(/\s+/gu, " ").trim())
    .filter(Boolean)
    .join("\n");
  const description =
    extracted.length >= 60
      ? extracted
      : dedicated && content.length < 60
        ? ""
        : content;
  return {
    ...(company ? { company } : {}),
    ...(role ? { role } : {}),
    description,
  };
}
export function postingText(html: string, readMetadata = true): string {
  return postingDetails(html, readMetadata).description;
}

export function publicPostingAddress(address: string) {
  return (
    isIP(address) === 4 &&
    parse(address).range() === "unicast" &&
    address !== "168.63.129.16"
  );
}

function readPage(url: URL, signal: AbortSignal) {
  if (
    !["https:", "http:"].includes(url.protocol) ||
    url.port ||
    url.username ||
    url.password ||
    isIP(url.hostname) ||
    url.hostname.includes(":") ||
    !url.hostname.includes(".")
  )
    throw new Error();
  return new Promise<IncomingMessage>((resolve, reject) => {
    const get = url.protocol === "https:" ? https : http;
    // Validate the actual address used to open each socket, including redirects.
    get(
      url,
      {
        agent: false,
        signal,
        family: 4,
        lookup: (name, _, done) => {
          lookup(name, { family: 4 }, (error, address) => {
            if (error || !publicPostingAddress(address))
              return done(error ?? new Error(), "", 4);
            done(null, address, 4);
          });
        },
        headers: { Accept: "text/html,text/plain" },
      },
      resolve,
    ).on("error", reject);
  });
}

async function readPosting(raw: string, signal: AbortSignal) {
  let url = new URL(raw);
  for (let i = 0; i < 4; i++) {
    const response = await readPage(url, signal);
    const code = response.statusCode ?? 0;
    if ([301, 302, 303, 307, 308].includes(code) && response.headers.location) {
      response.destroy();
      url = new URL(response.headers.location, url);
      continue;
    }
    const contentType = response.headers["content-type"];
    const type = contentType?.split(";")[0].trim().toLowerCase();
    if (code !== 200 || !type || !["text/html", "text/plain"].includes(type)) {
      response.destroy();
      break;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of response) {
      if (!Buffer.isBuffer(chunk)) throw new Error();
      size += chunk.length;
      if (size > 2000000) throw new Error();
      chunks.push(chunk);
    }
    const charset = contentType?.match(
      /;\s*charset\s*=\s*["']?([^;"'\s]+)/iu,
    )?.[1];
    const body = new TextDecoder(charset)
      .decode(Buffer.concat(chunks))
      .replaceAll("\0", "");
    const result =
      type === "text/plain"
        ? { description: body.trim() }
        : postingDetails(body);
    if (result.description.length >= 60 && result.description.length <= 50000)
      return result;
    if ("company" in result || "role" in result)
      return { ...result, description: "" };
    break;
  }
}

export async function fetchPosting(raw: string) {
  // One fresh connection for a stalled public read, within the client's 25s limit.
  for (const timeout of [9000, 12000]) {
    const signal = AbortSignal.timeout(timeout);
    try {
      const posting = await readPosting(raw, signal);
      if (posting) return posting;
      break;
    } catch (error) {
      const transient =
        error instanceof Error &&
        "code" in error &&
        ["ECONNRESET", "ETIMEDOUT", "EAI_AGAIN"].includes(String(error.code));
      if (!signal.aborted && !transient) break;
    }
  }
  throw new BadRequestException("Paste the job description instead.");
}
