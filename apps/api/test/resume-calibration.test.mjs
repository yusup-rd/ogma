import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import process, { loadEnvFile } from "node:process";
import { ConfigService } from "@nestjs/config";
import { ResumeAnalysisAiService } from "../dist/resumes/ai/resume-analysis-ai.service.js";
import {
  calibrationFixtures,
  calibrationExcerpts,
} from "./helpers/resume-calibration-fixtures.mjs";

test(
  "live labeled writing calibration",
  { skip: process.env.OGMA_LIVE_CALIBRATION !== "1", timeout: 480_000 },
  async (context) => {
    if (existsSync(".env.local")) loadEnvFile(".env.local");
    const service = new ResumeAnalysisAiService(new ConfigService());
    try {
      assert(
        service.configuration().available,
        "configure the server-side AI provider before live calibration",
      );
      let requests = 0;
      const checks = await service.analyze(
        calibrationExcerpts(),
        undefined,
        globalThis.AbortSignal.timeout(450_000),
        async (state) => {
          requests = state.requests;
        },
      );
      const results = calibrationFixtures.flatMap((fixture) =>
        Object.entries(fixture.ratings).map(([rule, [minimum, maximum]]) => {
          const finding = checks.find(
            (check) => check.id === `${rule}:${fixture.id}`,
          );
          return {
            fixture: fixture.id,
            rule,
            expected: [minimum, maximum],
            rating: finding?.rating ?? null,
            passed:
              finding?.rating !== null &&
              finding?.rating >= minimum &&
              finding?.rating <= maximum,
          };
        }),
      );
      const expectedCount = results.length;
      assert.equal(
        checks.length,
        expectedCount,
        "section policy must exclude ineligible judgments",
      );
      const configuration = service.configuration();
      const result = {
        capturedAt: new Date().toISOString(),
        model: configuration.model,
        endpoint: configuration.endpoint,
        requests,
        total: results.length,
        assessed: results.filter((item) => item.rating !== null).length,
        agreement: results.filter((item) => item.passed).length,
        results,
      };
      if (process.env.OGMA_CALIBRATION_OUTPUT)
        writeFileSync(
          process.env.OGMA_CALIBRATION_OUTPUT,
          JSON.stringify(result, null, 2),
        );
      context.diagnostic(
        `${result.agreement}/${result.total} labels within expected intervals; ${result.assessed} assessed over ${requests} requests`,
      );
      assert.deepEqual(
        results.filter((item) => !item.passed),
        [],
        "review calibration disagreements before changing any rubric weights",
      );
    } finally {
      service.onModuleDestroy();
    }
  },
);
