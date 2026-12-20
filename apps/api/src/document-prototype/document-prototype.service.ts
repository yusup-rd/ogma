import {
  Injectable,
  OnModuleDestroy,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from "docx";
import { setTimeout as wait } from "node:timers/promises";
import {
  chromium,
  type Browser,
  type BrowserContext,
  type Page,
} from "playwright";
import { renderSampleHtml } from "./render-sample-html";
import { sampleResume } from "./sample-resume";

const maxDocumentPages = { resume: 2, letter: 1, check: 1 };
type DocumentKind = keyof typeof maxDocumentPages;
type BrowserKind = "resume" | "letter";
const renderTimeout = 20_000;

@Injectable()
export class DocumentPrototypeService implements OnModuleDestroy {
  private readonly browsers = new Map<BrowserKind, Promise<Browser>>();
  private readonly printing = new Set<DocumentKind>();
  private readonly activeDocumentPages = { resume: 0, letter: 0, check: 0 };

  constructor(private readonly config: ConfigService) {}

  async onModuleDestroy() {
    await Promise.allSettled(
      [...this.browsers.values()].map(async (request) =>
        (await request).close(),
      ),
    );
  }

  exportPdf(includeHighlights: boolean) {
    return this.printPdf(renderSampleHtml(includeHighlights));
  }

  async prepareHtml(html: string, prepare: (page: Page) => Promise<void>) {
    return this.withDocumentPage(html, async (page) => {
      await prepare(page);
      return page.content();
    });
  }

  countPages(html: string, prepare: (page: Page) => Promise<void>) {
    return this.withDocumentPage(html, async (page) => {
      await prepare(page);
      return page.locator(".workspace > .page").count();
    });
  }

  inspectResume(
    html: string,
    prepare: (page: Page) => Promise<void>,
    kind: "resume" | "check" = "resume",
  ) {
    return this.withDocumentPage(
      html,
      async (page) => {
        await prepare(page);
        return page.locator(".workspace").evaluate((root) => {
          const sheets = Array.from(
            root.querySelectorAll<HTMLElement>(".page"),
          );
          const headings = Array.from(root.querySelectorAll<HTMLElement>("h2"));
          const content = Array.from(
            root.querySelectorAll<HTMLElement>("p, li, h1, h2, h3"),
          );
          const overflow = content.some((element) => {
            const sheet = element.closest<HTMLElement>(".page");
            if (!sheet) return false;
            const box = element.getBoundingClientRect();
            const bounds = sheet.getBoundingClientRect();
            return (
              box.bottom > bounds.bottom + 1 ||
              box.right > bounds.right + 1 ||
              box.left < bounds.left - 1 ||
              element.scrollWidth > element.clientWidth + 2
            );
          });
          return {
            text: (root as HTMLElement).innerText,
            headings: headings.map((element) => element.innerText),
            overflow,
            detachedHeadings: headings.some((heading) => {
              const first = heading
                .closest("section")
                ?.querySelector<HTMLElement>(".section-copy > :first-child");
              const sheet = heading.closest<HTMLElement>(".page");
              return Boolean(
                first &&
                sheet &&
                first.getBoundingClientRect().top >=
                  sheet.getBoundingClientRect().bottom,
              );
            }),
            smallText: content.some(
              (element) =>
                element.innerText.trim() &&
                parseFloat(getComputedStyle(element).fontSize) < 10.66,
            ),
            pageCount: sheets.length,
            readingUnits: Array.from(
              root.querySelectorAll<HTMLElement>("[data-reading-unit]"),
            ).flatMap((element) => {
              const sheet = element.closest<HTMLElement>(".page");
              const column = element.closest<HTMLElement>(".column");
              if (!sheet || !column || !element.innerText.trim()) return [];
              const origin = sheet.getBoundingClientRect();
              const box = element.getBoundingClientRect();
              const nearest = element.closest<HTMLElement>(
                "[data-preview-anchor]:not(section)",
              );
              const owner =
                element.closest<HTMLElement>("article[data-preview-anchor]") ??
                nearest;
              const anchor = owner?.dataset.previewAnchor ?? "";
              const project =
                owner !== nearest &&
                nearest?.dataset.previewAnchor?.startsWith("projects:")
                  ? nearest.dataset.previewAnchor.slice(9)
                  : undefined;
              const sectionAnchor =
                element.closest<HTMLElement>("section")?.dataset
                  .previewAnchor ?? "";
              const section = sectionAnchor.startsWith("proficiency:")
                ? "skills"
                : sectionAnchor.replace("section:", "");
              return [
                {
                  id: element.dataset.readingUnit!,
                  entry: section === "languages" ? "" : anchor,
                  field: project ? `project:${project}` : "export",
                  section,
                  page: sheets.indexOf(sheet) + 1,
                  column: Array.from(column.parentElement!.children).indexOf(
                    column,
                  ),
                  order: Number(element.dataset.readingUnit),
                  text: element.innerText,
                  x: (box.left - origin.left) * 0.75,
                  y: (box.top - origin.top) * 0.75,
                  width: box.width * 0.75,
                  height: box.height * 0.75,
                },
              ];
            }),
            links: Array.from(
              root.querySelectorAll<HTMLAnchorElement>("a[href]"),
            ).map((element) => ({
              url: element.href,
              label: element.innerText,
            })),
          };
        });
      },
      kind,
    );
  }

  async printPdf(
    html: string,
    prepare?: (page: Page) => Promise<void>,
    kind: DocumentKind = "resume",
  ) {
    if (this.printing.has(kind)) {
      throw new ServiceUnavailableException(
        "A PDF is already being rendered. Try again shortly.",
      );
    }

    this.printing.add(kind);
    try {
      return await this.withDocumentPage(
        html,
        async (page) => {
          await prepare?.(page);
          return page.pdf({
            preferCSSPageSize: true,
            printBackground: true,
            tagged: true,
          });
        },
        kind,
      );
    } finally {
      this.printing.delete(kind);
    }
  }

  private async withDocumentPage<T>(
    html: string,
    action: (page: Page) => Promise<T>,
    kind: DocumentKind = "resume",
  ) {
    if (this.activeDocumentPages[kind] >= maxDocumentPages[kind]) {
      throw new ServiceUnavailableException(
        "The document renderer is busy. Try again shortly.",
      );
    }

    this.activeDocumentPages[kind]++;
    try {
      // An unresponsive letter context may require closing its browser.
      const browserKind = kind === "letter" ? "letter" : "resume";
      const browserRequest = this.getBrowser(browserKind);
      const browser = await browserRequest;
      const deadline = new AbortController();
      const timeoutError = new Error("Document rendering timed out.");
      const expired = wait(renderTimeout, undefined, {
        signal: deadline.signal,
      }).then(() => {
        throw timeoutError;
      });
      const contextRequest = browser.newContext({ offline: true });
      let context: BrowserContext | undefined;
      try {
        const render = async (context: BrowserContext) => {
          const page = await context.newPage();
          page.setDefaultTimeout(10_000);
          await page.setContent(html);
          return action(page);
        };
        context = await Promise.race([contextRequest, expired]);
        return await Promise.race([render(context), expired]);
      } catch (error) {
        if (error === timeoutError && !context) {
          if (this.browsers.get(browserKind) === browserRequest)
            this.browsers.delete(browserKind);
          try {
            await browser.close({ reason: timeoutError.message });
          } finally {
            // Context creation can finish while the browser is shutting down.
            const lateContext = await contextRequest.catch(() => undefined);
            await lateContext?.close();
          }
        }
        throw error;
      } finally {
        deadline.abort();
        // Closing the context interrupts any Playwright work still using its page.
        await context?.close();
      }
    } catch {
      throw new ServiceUnavailableException(
        "The document could not be rendered. Check that Chromium is installed and try again.",
      );
    } finally {
      this.activeDocumentPages[kind]--;
    }
  }

  async exportDocx(includeHighlights: boolean) {
    const margin = 1020;
    const doc = new Document({
      title: sampleResume.name + " · Sample resume",
      styles: {
        default: { document: { run: { font: "Arial", size: 22 } } },
      },
      sections: [
        {
          properties: {
            page: {
              size: { width: 11906, height: 16838 },
              margin: {
                top: margin,
                right: margin,
                bottom: margin,
                left: margin,
              },
            },
          },
          children: sampleResume.pages.flatMap((blocks, index) => [
            new Paragraph({
              text: sampleResume.name,
              heading: HeadingLevel.TITLE,
              pageBreakBefore: index > 0,
            }),
            ...(index === 0
              ? [
                  new Paragraph(sampleResume.title),
                  new Paragraph(sampleResume.contact),
                ]
              : []),
            ...blocks.flatMap((block) => [
              new Paragraph({
                text: block.heading,
                heading: HeadingLevel.HEADING_1,
                keepNext: true,
              }),
              ...(block.detail
                ? [
                    new Paragraph({
                      children: [
                        new TextRun({ text: block.detail, bold: true }),
                      ],
                      keepNext: true,
                    }),
                  ]
                : []),
              ...(block.paragraphs ?? []).map((text) => new Paragraph(text)),
              ...(includeHighlights ? (block.highlights ?? []) : []).map(
                (text) => new Paragraph({ text, bullet: { level: 0 } }),
              ),
            ]),
          ]),
        },
      ],
    });

    return Packer.toBuffer(doc);
  }

  private getBrowser(kind: BrowserKind) {
    const active = this.browsers.get(kind);
    if (active) return active;

    const browserRequest = chromium
      .launch({
        channel: this.config.get<string>("CHROMIUM_CHANNEL"),
        timeout: 10_000,
      })
      .then((browser) => {
        browser.once("disconnected", () => {
          if (this.browsers.get(kind) === browserRequest)
            this.browsers.delete(kind);
        });
        return browser;
      })
      .catch((error: unknown) => {
        if (this.browsers.get(kind) === browserRequest)
          this.browsers.delete(kind);
        throw error;
      });

    this.browsers.set(kind, browserRequest);
    return browserRequest;
  }
}
