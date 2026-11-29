export const providerFindings = (findings) =>
  Object.fromEntries(
    findings.map(({ ruleId, excerptId, ...value }) => [
      `${ruleId}:${excerptId}`,
      value,
    ]),
  );
