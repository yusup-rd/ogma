import type { Candidate } from "@ogma/contracts/jobs";

type Finding = NonNullable<Candidate["fit"]>["findings"][number];

export function bestMatch(candidates: Candidate[]) {
  const recommended = candidates.find(
    (candidate) => candidate.recommended && candidate.fit?.suitable,
  );
  if (recommended) return recommended;
  // Only surface a starting point in the existing partial-match band.
  // A single isolated keyword or a title cannot justify a suggestion.
  return candidates.reduce<Candidate | undefined>((best, candidate) => {
    const fit = candidate.fit;
    if (
      !fit ||
      fit.label !== "Partial match" ||
      !fit.findings.some(hasEvidence)
    )
      return best;
    return fit.score > (best?.fit?.score ?? -1) ? candidate : best;
  }, undefined);
}

function hasEvidence(finding: Finding) {
  return finding.rating !== "missing" && !!finding.proof.trim();
}

export function fitGuidance(fit: NonNullable<Candidate["fit"]>) {
  const gaps = fit.findings.filter((f) => f.required && f.rating !== "matched");
  const missing = gaps.find((f) => f.rating === "missing");
  const suggestion = fit.findings.find(
    (f) => hasEvidence(f) && f.improvement.trim(),
  );
  const strength = fit.findings.find(
    (f) => f.rating === "matched" && hasEvidence(f),
  );
  return { gap: missing ?? gaps[0], suggestion, strength };
}
