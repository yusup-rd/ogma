import { RewriteNeedsDetailsError } from "./resume-rewrite-target";

export const rewriteReviewNote = (error?: unknown) => {
  if (
    error instanceof RewriteNeedsDetailsError &&
    error.reason === "unsupported-wording"
  )
    return "This draft includes wording we couldn’t verify. Check any added details before applying it.";
  return "This draft adds or changes details. Check that it describes your experience accurately before applying it.";
};

export function rewriteGuidance(rule: string, context = "", before = "") {
  if (
    /clean architecture|modular coding/iu.test(before) &&
    !/\b(?:controllers?|modules?|layers?|separated|extracted|reusable)\b/iu.test(
      before,
    )
  ) {
    const area = /\bNestJS\b/u.test(context)
      ? "NestJS controllers"
      : "the main application code";
    return {
      explanation:
        "The proposed rewrite could not be verified against your text. You can keep the original, or describe a concrete code change if you want a more specific version. A stated purpose or result does not need to be repeated or turned into a number.",
      question:
        "Which responsibilities did you separate, or which modules did you make reusable? One real example is enough.",
      example: `I separated business logic from ${area} and reused shared modules when building new features.`,
    };
  }
  if (rule === "supporting-detail")
    return {
      question:
        "What did you change, who used it, or what became easier because of your work? One concrete detail is enough; numbers are optional.",
      example:
        "I separated shared code into reusable modules so changes were easier to test.",
    };
  if (rule === "ownership")
    return {
      question: "Which part did you personally build, decide, or maintain?",
      example: "I built the sign-in flow and maintained its tests.",
    };
  return {
    question:
      "What does the unclear phrase refer to? Explain it in your own words.",
    example: "The reports helped the operations team track stock changes.",
  };
}
