import assert from "node:assert/strict";
import { test } from "node:test";
import { bestMatch, fitGuidance } from "../src/lib/jobs/fit-guidance.ts";

const evidence = {
  rating: "matched",
  required: true,
  proof: "Built React dashboards",
  improvement: "",
};
const missing = { ...evidence, rating: "missing", proof: "" };

function partial(score) {
  return {
    recommended: false,
    fit: {
      score,
      label: "Partial match",
      suitable: false,
      findings: [evidence, missing],
    },
  };
}

test("a suitable recommendation takes priority over a higher partial score", () => {
  const recommended = {
    recommended: true,
    fit: { score: 75, suitable: true, label: "Good match" },
  };
  assert.equal(bestMatch([partial(90), recommended]), recommended);
});

test("the best supported partial match preserves order on ties", () => {
  const first = partial(80);
  assert.equal(bestMatch([partial(60), first, partial(80)]), first);
  assert.equal(first.recommended, false);
});

test("weak, insufficient and unsupported results never become a suggested CV", () => {
  const weak = partial(25);
  weak.fit.label = "Limited match";
  const insufficient = partial(100);
  insufficient.fit.label = "Limited evidence";
  const unsupported = partial(80);
  unsupported.fit.findings = [missing];
  assert.equal(bestMatch([weak, insufficient, unsupported]), undefined);
  assert.equal(bestMatch([]), undefined);
});

test("mandatory gaps take priority and only documented work supports edits", () => {
  const gap = { ...missing, improvement: "Add unrelated experience" };
  const edit = { ...evidence, improvement: "Emphasize the dashboard project" };
  const findings = [{ ...evidence, rating: "partial" }, gap, edit];
  const result = fitGuidance({ findings });
  assert.equal(result.gap, gap);
  assert.equal(result.suggestion, edit);
  assert.equal(result.strength, edit);
  assert.equal(
    fitGuidance({ findings: [gap, evidence] }).suggestion,
    undefined,
  );
});
