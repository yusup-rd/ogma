export const providerFindings = (findings) =>
  Object.fromEntries(
    findings.map((finding) => {
      const value = { ...finding, reviewerNote: finding.reviewerNote ?? null };
      delete value.ruleId;
      delete value.excerptId;
      delete value.quote;
      return [`${finding.ruleId}:${finding.excerptId}`, value];
    }),
  );
