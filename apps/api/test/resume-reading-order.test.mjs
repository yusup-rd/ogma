import { test } from "node:test";
import assert from "node:assert/strict";
import { inspectReadingOrder } from "../dist/resumes/resume-reading-order.js";

const unit = (id, text, y, column = 0, page = 1) => ({
  id,
  entry: `experience:entry-${id}`,
  section: "experience",
  page,
  column,
  order: Number(id),
  text,
  x: column * 200,
  y,
  width: 150,
  height: 15,
});
const run = (unit) => ({
  text: unit.text,
  x: unit.x,
  y: unit.y + 1,
  width: 100,
  height: 10,
  direction: "ltr",
  markedId: `mc-${unit.id}`,
});
const page = (units) => ({
  page: 1,
  width: 600,
  height: 800,
  runs: units.map(run),
  tags: units.map((unit) => ({ id: `mc-${unit.id}`, roles: ["P"] })),
});

test("identical headings cannot hide swapped entry extraction", () => {
  const units = [
    unit("0", "Built stock tools", 10),
    unit("1", "Coordinated field teams", 40),
  ];
  const pdf = page(units);
  assert.equal(inspectReadingOrder(units, [pdf]).rating, 5);
  pdf.runs.reverse();
  const result = inspectReadingOrder(units, [pdf]);
  assert.equal(result.rating, 0);
  assert.match(result.reason, /Extraction order: out of sequence/);
  assert.match(result.reason, /Tagged logical order: verified/);
  assert.equal(result.evidence[0].page, 1);
});

test("interleaved columns fail without vertically sorting text", () => {
  const units = [
    unit("0", "Main heading", 10),
    unit("1", "Main paragraph", 40),
    unit("2", "Side heading", 10, 1),
    unit("3", "Side paragraph", 40, 1),
  ];
  const pdf = page(units);
  pdf.runs = [pdf.runs[0], pdf.runs[2], pdf.runs[1], pdf.runs[3]];
  assert.equal(inspectReadingOrder(units, [pdf]).rating, 0);
});

test("tags are checked independently from extraction", () => {
  const units = [
    unit("0", "First passage", 10),
    unit("1", "Second passage", 40),
  ];
  const pdf = page(units);
  pdf.tags.reverse();
  const result = inspectReadingOrder(units, [pdf]);
  assert.equal(result.rating, 0);
  assert.match(result.reason, /Extraction order: verified/);
  assert.match(result.reason, /Tagged logical order: out of sequence/);
});

test("missing, partial and duplicate tags cannot earn a pass", () => {
  const units = [
    unit("0", "First passage", 10),
    unit("1", "Second passage", 40),
  ];
  for (const tags of [
    null,
    [],
    [page(units).tags[0]],
    [page(units).tags[0], page(units).tags[0]],
  ]) {
    assert.equal(
      inspectReadingOrder(units, [{ ...page(units), tags }]).rating,
      null,
    );
  }
});

test("repeated titles use geometry; overlapping duplicate regions remain unassessed", () => {
  const units = [unit("0", "Engineer", 10), unit("1", "Engineer", 40)];
  assert.equal(inspectReadingOrder(units, [page(units)]).rating, 5);
  units[1].y = units[0].y;
  assert.equal(inspectReadingOrder(units, [page(units)]).rating, null);
});

test("missing text and unsupported directions remain unassessed", () => {
  const units = [
    unit("0", "First passage", 10),
    unit("1", "Second passage", 40),
  ];
  const pdf = page(units);
  pdf.runs.pop();
  assert.equal(inspectReadingOrder(units, [pdf]).rating, null);
  const rtl = page(units);
  rtl.runs[0].direction = "rtl";
  assert.equal(inspectReadingOrder(units, [rtl]).rating, null);
});

test("Cyrillic and entry continuations preserve page-local ordering", () => {
  const first = [
    unit("0", "Проекты команды", 10),
    unit("1", "Подготовил отчёты", 40),
  ];
  const second = [
    unit("1", "Продолжение проекта", 10, 0, 2),
    unit("2", "Другой проект", 40, 0, 2),
  ];
  assert.equal(
    inspectReadingOrder(
      [...first, ...second],
      [page(first), { ...page(second), page: 2 }],
    ).rating,
    5,
  );
});

test("an omitted PDF page cannot silently pass", () => {
  const units = [unit("0", "Page one", 10), unit("1", "Page two", 10, 0, 2)];
  assert.equal(inspectReadingOrder(units, [page([units[0]])]).rating, null);
});

test("unsupported pages preserve proven stream and tag failures in either page order", () => {
  for (const failure of ["stream", "tags"]) {
    for (const unsupported of ["direction", "overlap", "text", "duplicate"]) {
      for (const unsupportedFirst of [false, true]) {
        const supportedUnits = [
          unit("0", "Main heading", 10),
          unit("1", "Main paragraph", 40),
          unit("2", "Side heading", 10, 1),
          unit("3", "Side paragraph", 40, 1),
        ];
        const supportedPage = page(supportedUnits);
        if (failure === "stream") {
          supportedPage.runs = [
            supportedPage.runs[0],
            supportedPage.runs[2],
            supportedPage.runs[1],
            supportedPage.runs[3],
          ];
        } else supportedPage.tags.reverse();
        const unsupportedUnits = [
          unit("4", "Other heading", 10, 0, 2),
          unit("5", "Other paragraph", 40, 0, 2),
        ];
        const unsupportedPage = { ...page(unsupportedUnits), page: 2 };
        if (unsupported === "direction") {
          unsupportedPage.runs[0].direction = "rtl";
        } else if (unsupported === "overlap") {
          unsupportedUnits[1].y = unsupportedUnits[0].y;
        } else if (unsupported === "text") {
          unsupportedPage.runs.pop();
        } else unsupportedUnits[1].id = unsupportedUnits[0].id;
        const result = inspectReadingOrder(
          [...supportedUnits, ...unsupportedUnits],
          unsupportedFirst
            ? [unsupportedPage, supportedPage]
            : [supportedPage, unsupportedPage],
        );
        assert.equal(
          result.rating,
          0,
          `${failure}/${unsupported}/${unsupportedFirst}`,
        );
        assert(result.evidence.length > 0);
        assert(result.evidence.every((anchor) => anchor.page === 1));
        assert.match(result.reason, /out of sequence/);
        assert.match(result.reason, /not fully assessed/);
      }
    }
  }
});

test("a missing page cannot hide a measured failure on another page", () => {
  const first = [
    unit("0", "First passage", 10),
    unit("1", "Second passage", 40),
  ];
  const missing = unit("2", "Missing page", 10, 0, 2);
  const pdf = page(first);
  pdf.runs.reverse();
  const result = inspectReadingOrder([...first, missing], [pdf]);
  assert.equal(result.rating, 0);
  assert(result.evidence.length > 0);
  assert.match(result.reason, /do not cover every rendered text region/);
});

test("unsupported pages prevent a pass without an established failure", () => {
  const first = [
    unit("0", "First passage", 10),
    unit("1", "Second passage", 40),
  ];
  const second = [unit("2", "Other passage", 10, 0, 2)];
  const unsupportedPage = { ...page(second), page: 2 };
  unsupportedPage.runs[0].direction = "rtl";
  const result = inspectReadingOrder(
    [...first, ...second],
    [page(first), unsupportedPage],
  );
  assert.equal(result.rating, null);
  assert.deepEqual(result.evidence, []);
  assert.match(result.reason, /Extraction order: not fully assessed/);
  assert.doesNotMatch(result.reason, /Both preserve/);
});

test("a title separated from its own description is detected", () => {
  const units = [
    unit("0", "First title", 10),
    unit("1", "First description", 30),
    unit("2", "Second title", 60),
    unit("3", "Second description", 80),
  ];
  const pdf = page(units);
  pdf.runs = [pdf.runs[0], pdf.runs[2], pdf.runs[1], pdf.runs[3]];
  assert.equal(inspectReadingOrder(units, [pdf]).rating, 0);
});

test("interleaving after a correct prefix still supplies entry evidence", () => {
  const units = [
    unit("0", "Built reports", 10),
    unit("1", "Reviewed data", 40),
  ];
  const pdf = page(units);
  pdf.runs = [
    { ...run(units[0]), text: "Built" },
    run(units[1]),
    { ...run(units[0]), text: "reports" },
  ];
  const result = inspectReadingOrder(units, [pdf]);
  assert.equal(result.rating, 0);
  assert(result.evidence.length > 0);
});

test("tags cannot scramble spans within an otherwise correctly ordered paragraph", () => {
  const units = [
    unit("0", "Built reports", 10),
    unit("1", "Reviewed data", 40),
  ];
  const pdf = page(units);
  pdf.runs = [
    { ...run(units[0]), text: "Built", markedId: "first" },
    { ...run(units[0]), text: "reports", markedId: "second" },
    run(units[1]),
  ];
  pdf.tags = [
    { id: "second", roles: ["Span"] },
    { id: "first", roles: ["Span"] },
    pdf.tags[1],
  ];
  const result = inspectReadingOrder(units, [pdf]);
  assert.equal(result.rating, 0);
  assert.match(result.reason, /Extraction order: verified/);
  assert.match(result.reason, /Tagged logical order: out of sequence/);
  assert(result.evidence.length > 0);
});

test("reading-order evidence never splits an emoji at its display limit", () => {
  const units = [
    unit("0", "a".repeat(499) + "😀 extra words", 10),
    unit("1", "Another entry", 40),
  ];
  const pdf = page(units);
  pdf.runs.reverse();
  const result = inspectReadingOrder(units, [pdf]);
  assert.equal(result.rating, 0);
  assert(result.evidence.length > 0);
  assert(result.evidence.every((anchor) => anchor.excerpt.isWellFormed()));
});
