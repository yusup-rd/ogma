export const providerFindings = (findings) =>
  Object.fromEntries(
    findings.map(({ ruleId, excerptId, reviewerNote = null, ...value }) => [
      `${ruleId}:${excerptId}`,
      { ...value, reviewerNote },
    ]),
  );
