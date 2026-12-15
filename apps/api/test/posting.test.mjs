import test from "node:test";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import https from "node:https";
import dns from "node:dns";
import { Readable } from "node:stream";
import { BadRequestException, UnauthorizedException } from "@nestjs/common";
import {
  fetchPosting,
  postingText,
  postingDetails,
  publicPostingAddress,
} from "../dist/jobs/posting.js";
import { PostingController } from "../dist/jobs/posting.controller.js";

test("posting redirects validate the new socket and keep only bounded readable content", async (t) => {
  const text =
    "Build accessible mobile software and support the team with TypeScript reviews.";
  let redirect = "/description";
  let body = text;
  let contentType = "text/plain; charset=UTF-8";
  const visited = [];
  t.mock.method(dns, "lookup", (name, _, done) => {
    done(null, name === "jobs.example" ? "8.8.8.8" : "10.0.0.1", 4);
  });
  t.mock.method(https, "get", (url, options, done) => {
    const request = new Readable({ read() {} });
    Promise.resolve().then(() =>
      options.lookup(url.hostname, {}, (error, address) => {
        if (error) return request.emit("error", error);
        visited.push(address);
        const response = Readable.from([Buffer.from(body)]);
        response.statusCode = url.pathname === "/" ? 302 : 200;
        response.headers = {
          location: redirect,
          "content-type": contentType,
        };
        done(response);
      }),
    );
    return request;
  });
  assert.deepEqual(await fetchPosting("https://jobs.example"), {
    description: text,
  });
  redirect = "https://internal.example/description";
  await assert.rejects(
    fetchPosting("https://jobs.example"),
    BadRequestException,
  );
  assert.deepEqual(visited, ["8.8.8.8", "8.8.8.8", "8.8.8.8"]);
  contentType = "text/html";
  const html = `<p>${text}</p><script></script>`;
  const padded = (bytes) =>
    html.replace(
      "</script>",
      "x".repeat(bytes - Buffer.byteLength(html)) + "</script>",
    );
  body = padded(1999999);
  assert.deepEqual(await fetchPosting("https://jobs.example/description"), {
    description: text,
  });
  body = padded(2000001);
  await assert.rejects(
    fetchPosting("https://jobs.example/description"),
    BadRequestException,
  );
});

test("posting decoding honors the declared charset and defaults to UTF-8", async (t) => {
  const description =
    "Développer une expérience accessible pour toute l’équipe des produits.";
  let body = Buffer.from(description);
  let type = "text/plain";
  t.mock.method(https, "get", (_, __, done) => {
    const response = Readable.from([body]);
    response.statusCode = 200;
    response.headers = { "content-type": type };
    done(response);
    return response;
  });
  const url = "https://jobs.example/engineer";
  assert.deepEqual(await fetchPosting(url), { description });
  type = 'text/html; CHARSET="windows-1252"';
  body = Buffer.from(`<p>\0${description.replace("’", "\x92")}</p>`, "latin1");
  assert.deepEqual(await fetchPosting(url), { description });
});

test("an incomplete dedicated description never imports unrelated page text", () => {
  const page =
    "<title>Engineer at Example</title><p>" +
    "Unrelated content. ".repeat(10) +
    "</p>";
  for (const source of [
    '<div class="job__description"></div>',
    '<section class="job__description"><p>Details coming soon</p></section>',
    '<script type="application/ld+json">{"@type":"JobPosting","description":"Pending"}</script>',
  ]) {
    assert.deepEqual(postingDetails(page + source), {
      role: "Engineer",
      company: "Example",
      description: "",
    });
  }
});

test("retry a dropped public connection once, without retrying a rejected page", async (t) => {
  const description =
    "Build accessible React and Next.js applications with TypeScript and CSS.";
  let attempts = 0;
  let mode = "recover";
  t.mock.method(https, "get", (_, options, done) => {
    const request = new Readable({ read() {} });
    Promise.resolve().then(() => {
      attempts++;
      if (mode === "drop" || (mode === "recover" && attempts === 1)) {
        request.emit(
          "error",
          Object.assign(new Error(), { code: "ECONNRESET" }),
        );
        return;
      }
      const response = Readable.from([Buffer.from(description)]);
      response.statusCode = mode === "reject" ? 403 : 200;
      response.headers = { "content-type": "text/plain" };
      done(response);
    });
    return request;
  });
  const url = "https://jobs.example/engineer";
  assert.deepEqual(await fetchPosting(url), { description });
  assert.equal(attempts, 2);
  mode = "drop";
  await assert.rejects(fetchPosting(url), BadRequestException);
  assert.equal(attempts, 4);
  mode = "reject";
  await assert.rejects(fetchPosting(url), BadRequestException);
  assert.equal(attempts, 5);
});

test("posting text preserves requirements and removes unrelated active content", () => {
  assert.equal(
    postingText(
      "<head><title>Hire</title></head><nav>Elsewhere</nav><h1>Engineer</h1><p>Build <b>tools</b> &amp; tests.</p><script>hidden</script><li>Node.js</li><li>React</li><footer>Links</footer>",
    ),
    "Engineer\nBuild tools & tests.\nNode.js\nReact",
  );
});
test("prefer one structured posting, falling back to body text for invalid data", () => {
  const text =
    "Build accessible mobile software and support the team with TypeScript reviews.";
  const metadata = JSON.stringify({
    "@graph": [{ "@type": "JobPosting", description: "<p>" + text + "</p>" }],
  });
  const html =
    '<head><script type="application/ld+json">' +
    metadata +
    "</script></head><body>Fallback</body>";
  assert.equal(postingText(html), text);
  assert.equal(postingText(html.replace(metadata, "malformed")), "Fallback");
});
test("a Greenhouse placeholder title still identifies the employer without guessing from other images", () => {
  const logo = (name) =>
    `<img src="https://recruiting.cdn.greenhouse.io/external_greenhouse_job_boards/logos/123/logo.png" alt="${name} Logo"/>`;
  const header = "<title>page_title</title>";
  const job =
    "<h1>Web Developer</h1><div class='job__description'>Build React and Next.js applications using TypeScript and accessible components.</div>";
  const result = postingDetails(header + logo("Northstar") + job);
  assert.equal(result.company, "Northstar");
  assert.equal(result.role, "Web Developer");
  assert.equal(postingDetails(header + job + logo("Other")).company, undefined);
  assert.equal(
    postingDetails(header + logo("A") + logo("B") + job).company,
    undefined,
  );
  assert.equal(
    postingDetails(
      "<title>Job Application for Web Developer at Oak</title>" +
        logo("Other") +
        job,
    ).company,
    "Oak",
  );
});

test("posting fields prefer structured metadata and fall back to a job board title", () => {
  const description =
    "Build responsive Next.js products with React and TypeScript for distributed teams.";
  const metadata = JSON.stringify({
    "@type": "JobPosting",
    title: "Engineer",
    hiringOrganization: { name: "Northstar" },
    description: "<p>" + description + "</p>",
  });
  assert.deepEqual(
    postingDetails(
      '<h1>Careers</h1><script type="application/ld+json">' +
        metadata +
        "</script>",
    ),
    { role: "Engineer", company: "Northstar", description },
  );
  assert.deepEqual(
    postingDetails(
      '<title>Job Application for UI Engineer at Oak &amp; Co</title><div class="job__description body"><p>' +
        description +
        "</p></div><p>Apply now</p>",
    ),
    { role: "UI Engineer", company: "Oak & Co", description },
  );
  assert.deepEqual(
    postingDetails("<h1>Developer</h1><p>" + description + "</p>"),
    { role: "Developer", description: "Developer\n" + description },
  );
});
test("posting reader only contacts public destinations and needs an owner", async () => {
  for (const candidate of [
    "127.0.0.1",
    "0.0.0.0",
    "10.1.1.2",
    "192.168.3.8",
    "172.16.0.1",
    "100.64.1.1",
    "169.254.169.254",
    "168.63.129.16",
    "::1",
    "::ffff:127.0.0.1",
    "224.0.0.1",
    "192.0.2.1",
  ]) {
    assert.equal(publicPostingAddress(candidate), false, candidate);
  }
  assert.equal(publicPostingAddress("8.8.8.8"), true);
  for (const url of [
    "https://127.1",
    "file:///etc",
    "http://[::1]",
    "http://example.test:2222/",
    "https://user@example.test/",
    "https://localhost/",
  ]) {
    await assert.rejects(fetchPosting(url), BadRequestException);
  }
  const controller = new PostingController();
  assert.throws(() => controller.read({}, {}), UnauthorizedException);
  assert.throws(
    () => controller.read({ ownerId: "owner" }, { postingUrl: "" }),
    BadRequestException,
  );
});
