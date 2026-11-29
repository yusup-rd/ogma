# Resume AI workflow

The non-AI pipeline remains in [`../resume-analysis.service.ts`](../resume-analysis.service.ts). It prepares the saved document/export, runs measurements, requests writing review, computes scores, and persists the report. AI-only behavior is here:

- [`resume-ai-excerpts.ts`](resume-ai-excerpts.ts) selects approved writing with section and entry labels. [`resume-review-text.ts`](resume-review-text.ts) joins soft wraps and splits long writing into parts of at most 600 characters while retaining meaningful boundaries.
- [`resume-ai-batches.ts`](resume-ai-batches.ts) groups parts by expected findings and response size. A part is a summary or entry-description chunk, not a page. The number of requests varies by CV.
- [`resume-ai-prompts.ts`](resume-ai-prompts.ts) holds both system prompts: writing assessment and fact-preserving rewrite generation.
- [`resume-analysis-ai.service.ts`](resume-analysis-ai.service.ts) passes the relevant prompt as `instructions` into `structuredResponse`. That function sends `instructions` as the system message and `JSON.stringify(input)` as the user message. Assessment input is the approved parts; rewrite input is the approved passage/context, section, issue, and any user-supplied facts.
- [`resume-semantic-policy.ts`](resume-semantic-policy.ts) enforces section eligibility and complete-quote requirements. [`resume-ai-findings.ts`](resume-ai-findings.ts) validates each judgment, preserves independent valid findings, and supplies application-owned explanations.
- [`resume-ai-errors.ts`](resume-ai-errors.ts) classifies safe failure codes. Raw provider errors can contain resume text and must not be logged or stored.
- [`resume-suggestions.service.ts`](resume-suggestions.service.ts) manages preview, explicit generation approval, expiring proposals, checkpoints, and revision-checked application. [`resume-rewrite-target.ts`](resume-rewrite-target.ts) isolates the affected passage, checks supported facts, and edits it after approval.

Configuration remains server-side: `AI_API_KEY`, `AI_BASE_URL`, and `AI_MODEL`. This implementation expects an HTTPS OpenAI-compatible chat-completion endpoint supporting the configured structured-output and reasoning parameters. Another protocol requires an explicit, tested adapter; a key or URL cannot describe a provider’s API format automatically. User-facing wording is always AI.

Reports record safe issues and attempted/planned request counts. Missing AI findings never earn zero or full credit: they are excluded, with explicit Non-AI score or Partial score coverage in the UI. Provider calls have deadlines, bounded response bodies, and no automatic retries. A consent preview and applying an already-generated suggestion do not call the provider.
