# Ogma

Private resume builder. The web app lives in `apps/web` and the API in `apps/api`. See [PLAN.md](PLAN.md) and [ARCHITECTURE.md](ARCHITECTURE.md).

## Local development

Use Node.js 24.15 or later on the 24.x line, Corepack, and Docker Compose. Run these commands from the repository root.

1. Copy `.env.example` to `.env.local` at the root and in both apps if the local files are missing. PostgreSQL defaults to host port 5432. If you change its credentials or port, update the API's `DATABASE_URL` too.
2. Run `corepack yarn install --immutable`.
3. Start PostgreSQL with `corepack yarn db:up`. Use `corepack yarn db:down` to stop it and retain its data.
4. Apply the local PostgreSQL migrations with `corepack yarn db:migrate`.
5. Install Playwright Chromium with `corepack yarn workspace @ogma/api exec playwright install chromium`.
6. Run `corepack yarn dev`. Open [Ogma](http://localhost:3000) or check [API health through Next.js](http://localhost:3000/api/health). NestJS listens on port 3001.

Run `corepack yarn build`, `corepack yarn lint`, `corepack yarn typecheck`, and `corepack yarn format:check` before integrating changes.

The API health route is a process check. `/api/health/ready` checks PostgreSQL and the resume, authentication, and checkpoint tables. After signing in, use the Resumes dashboard to create, search, duplicate, or archive drafts. Ogma autosaves edits to PostgreSQL and checks the draft revision before saving, restoring a checkpoint, or exporting. Switch to Design to choose one of 24 layouts and tune its style. PDF export uses Playwright Chromium by default. For local development, you can set `CHROMIUM_CHANNEL=msedge` in `apps/api/.env.local` to use an installed Microsoft Edge browser.

## Clerk sign-in

1. Create a Clerk development instance for Ogma. Enable email address, username, and password in **User & authentication**, along with email verification. Enable **Google** as a social connection for sign-up and sign-in. [Clerk sign-up and sign-in settings](https://clerk.com/docs/guides/configure/auth-strategies/sign-up-sign-in-options) · [Clerk Google connection](https://clerk.com/docs/guides/configure/auth-strategies/social-connections/google)
2. In `apps/web/.env.local`, set `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` from that instance. Clerk development keys start with `pk_test_` and `sk_test_`. Ogma configures the sign-in and sign-up routes in code.
3. In `apps/api/.env.local`, set `CLERK_PUBLISHABLE_KEY` to the same publishable key, `CLERK_SECRET_KEY` to the same secret, and `OGMA_PUBLIC_ORIGIN=http://localhost:3000`. Use the actual browser origin when deploying.
4. Restart both apps. Open Ogma using the configured origin. Test email registration and verification, username and password sign-in, Google sign-in, and sign-out. Verify that a second account opens a separate workspace.

### Temporary presentation mode

For a short demo before authentication is enabled, set `OGMA_DEMO_MODE=true` in `apps/api/.env.local` and `NEXT_PUBLIC_OGMA_DEMO_MODE=true` in `apps/web/.env.local`, then restart both apps. All visitors use one shared demo workspace. Set both values back to `false` before enabling Clerk.

### Existing Google workspace

Before the old owner signs in through Clerk, set `CLERK_LEGACY_GOOGLE_SUBJECT` in the API to the previous `OIDC_OWNER_SUBJECT`. Rehearse on a copy of the database first. Sign in with Google using that same Google account. The API checks the verified external account’s Google subject through Clerk, preserves Ogma’s workspace ID, and clears the old sessions for that workspace. Verify the CVs, Library, and job history before removing the migration setting. A Clerk user who already received a separate workspace requires explicit reconciliation before linking.

## Optional AI configuration

Resume Check supports optional, server-side language analysis. Keep your AI API key in `apps/api/.env.local`. This version was developed and tested with Groq using the configuration below:

```dotenv
AI_API_KEY=<your-ai-api-key>
AI_BASE_URL=https://api.groq.com/openai/v1
AI_MODEL=openai/gpt-oss-120b
```

Restart the API after changing these values. Click **Run Resume Check** to combine PDF checks and AI writing review. A short confirmation offers **View text being sent** before any writing is sent to AI. Use **Check without AI** for PDF checks alone. PDF is used internally without a format label; DOCX downloads remain available separately. When AI is not configured or there is no writing to review, the main action runs PDF checks with an inline explanation. Each AI run includes all supported writing from the resolved CV, excluding contact fields and photos. There is no twenty-part cap or current run allowance. Entry descriptions stay together as review context, including imported lines beginning with names, acronyms, numbers or other scripts. Explicit list markers remain visible, and the CV is not edited. Complete passages are reviewed with their entry context. Oversized selections are bounded before consent and remain visible; targets too large for a provider batch are marked unassessed. The confirmation shows exactly what will be sent. AI requests contain up to four entries and eighteen applicable judgments and paced using available token-limit headers; free-tier runs may take several minutes. Provider failures and unsupported or low-confidence judgments remain visibly unassessed. An incomplete AI review shows a semantic red alert with its recorded reason, and the score is labeled Non-AI score or Partial score so missing AI checks cannot look like a completed combined review. No CV text is changed by analysis. For a writing finding, choose **Suggest a fix**, review the passage and context before generation, then review **Before / After** before applying. Missing facts may produce a clearly flagged illustrative draft and an optional specific question. Check every added detail in Before / After before applying. Applying saves a recovery checkpoint and marks the old report outdated; rerunning remains your choice. Cover-letter flows remain planned work.

Detailed reports include category scores, evidence, suggested next steps, saved history, and actual persisted stages that remain observable after navigation. ATS scores use rubric 2 with provisional weights and summarize completed resume checks; Job Match remains separate. PDF parsing checks use the generated artifact; Word geometry remains unassessed. Earlier rubric 1 reports remain stored for compatibility but are no longer shown in the editor. Run `corepack yarn workspace @ogma/api test` for synthetic scoring, evidence-validation, batching, history, and lifecycle regressions.

Engine 3.2 checks supported PDF entry, paragraph and column sequences against measured renderer regions, independently checking extraction order and tagged logical order. Incomplete text alignment, overlapping regions, unsupported directions and incomplete tags cannot earn a pass. Milestone 4 is functionally complete. See [PLAN.md](PLAN.md) for verification coverage and the final release-readiness phase, including deployment, cross-device verification and Safari acceptance after the functional milestones.

Weekly AI-run allowances are planned for a later milestone. Provider rate limits apply to all accounts.

The editor shows its last acknowledged revision beside the save status, and resume list metadata shows the saved revision. Revisions are version counters; History checkpoints are preserved, restorable snapshots. AI workflow and prompt navigation are documented in [the resume AI folder](apps/api/src/resumes/ai/README.md).
