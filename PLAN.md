# Ogma product plan

Ogma is a private, single-owner resume builder. The name comes from Ogma, a figure in Irish mythology associated with skilled speech and poetry. The proposed hostname is `ogma.yusuprd.com`. [University of Glasgow Ogham project](https://ogham.glasgow.ac.uk/index.php/2025/03/05/ogam-ogma-and-ogmios/)

## Core workflow

1. Start with a blank CV, import an existing PDF or DOCX, or duplicate a saved CV. When the Library is empty, offer to add reusable content before starting a blank CV.
2. Build a master library of personal details, experience, education, projects, skills, certifications, languages, links, and reusable bullets. Review imported content before adding it to the library or creating a CV.
3. Build a CV by ticking the sections, entries, and bullets to include. Rename and reorder sections, add custom sections, and tailor selected content inside that CV. Offer explicit review and sync when selected library content changes. Save named checkpoints and restore one as a new draft revision.
4. Choose a template and tune the design in a live A4 preview. Save settings independently for each CV so a dense two-page CV can use different typography and spacing from a one-page CV. Template defaults work immediately, with reset available at the field, section, and CV level as applicable.
5. Run **Resume Check** on demand, fix prioritized findings, then export a selectable-text PDF or editable Word DOCX.

### Starting a resume with an empty Library

- When the user clicks **New resume** and the Library is empty, show a modal before creating a draft. Explain that one saved detail, such as their name, a skill, or a job, can be reused. **Go to Library** is the primary action. **Start blank** creates a draft and opens the editor immediately. Dismissing the modal returns them to the dashboard.
- Once the user saves their first piece of content through this flow, show a **Continue to new resume** action in the Library so they can resume the task. When the Library already has content, **New resume** opens the editor directly.
- Apply this check to **New resume**. Opening existing resumes, duplicating them, and importing a PDF or DOCX each follow their own flow. An import can supply the first Library content after the user reviews and saves it.

## Editor and design

- Desktop uses a split view with structured editing on the left and a zoomable, paginated A4 preview on the right. Mobile uses **Edit** and **Preview** views with full editing, accessible reorder buttons, and preserved scroll and form state when switching.
- Keep the English interface light only. Use Inter for UI typography, a warm canvas, white paper, dark ink, and a restrained deep purple accent. Keep CV color palettes and fonts independent of the app chrome. Use a tinted or subtly translucent sticky toolbar only where it overlaps scrolling content, with an opaque fallback.
- Group editing into **Content**, **Design**, and **Resume Check**. Remember the selected tab in the URL so a refresh returns to it. Put common controls first, with advanced spacing behind an explicit disclosure. Show saving, saved, and retry states near the CV title. Keep typing, toggles, and numeric changes immediately responsive. Use subtle press feedback and short, interruptible pointer transitions. Keep keyboard navigation immediate and respect reduced motion and transparency preferences.
- Ship 23 curated layouts as editable template options, preserving their column structure, header placement, section order, and photo or logo slots. Use the same resume content across templates and restore the style settings previously saved for each template.
- Include a 24th template, **Essential**, based on the supplied CV. Use a single column, Poppins, compact entries, and numeric dates with a hyphen separator. Make contact and document links interactive in the live preview.
- Include palette presets and custom accent colors, curated fonts, body and heading sizes, weight, line height, letter spacing, four-sided page margins, header padding, section and item gaps, bullet spacing, and photo size and crop on supported templates. Offer per-section typography and spacing overrides plus a break-before control for sections. Use automatic pagination with visible page boundaries and intentional splitting of long content.
- Preserve Unicode input and editable section titles, including Russian examples such as `Проекты`. Ship English copy and English text heuristics. Test Cyrillic rendering and extraction in both exports.
- Put section renaming beside Content headings. Keep renamed titles with the CV across template changes. Preview unsaved Content edits immediately; Save commits a section and Cancel restores it. Require saved sections before exports and checkpoint actions.
- Offer a persistent CV lock to protect saved drafts. Locked CVs remain editable for preview; apply content locally, then explicitly unlock and save or discard the preview. Prompt before leaving a changed locked preview. Provide a Lock/Unlock icon in dashboard row actions without a separate status label. Always show paper size and template, and report pending or unavailable page counts explicitly. Use a document skeleton until the saved thumbnail is fully ready.

## Resume Check and job matching

Ogma cannot know how a particular employer configures its applicant tracking system. Present Resume Check as a general ATS score with clear findings and next steps. The score summarizes completed checks; it does not promise passing every employer’s parser. Keep export parseability separate from writing quality and job-specific match so users can see what each result measures.

- Offer one **Run Resume Check** action for the saved CV, combining PDF export checks and AI writing review. Use PDF automatically without a format selector; DOCX downloads remain available separately. Keep **Check without AI** as a secondary action. Before sending CV text, show a simple confirmation with **View text being sent** available. Show real progress stages and keep the prior report visible until a replacement finishes.
- Use a two-level report: a compact overview with an overall 0–100 score, category scores, and issue counts; and linked details with an anchor to the affected field, entry, or export page. Include the evidence, why it matters, confidence, and an actionable next step. Show good, needs-attention, advisory, and not-assessed states. Do not hide checks behind paid gates.
- Derive Resume Check parseability findings from the actual PDF that Ogma generates, while keeping the interface focused on **Resume Check**, without a format label. Compare extracted text, fields, links, headings, and supported reading-order measurements with the resolved CV. Keep DOCX export verification separate from this user flow. Report observed loss, misordering, clipping, or unsupported measurement; do not penalize columns, photos, or decorative elements solely for being present when the exported text remains readable.
- Score applicable criteria on a versioned, evidence-based rubric. Use partial ratings rather than all-or-nothing pass/fail points, reserve Good for 5/5 and show 4/5 as Could improve, show category breakdowns, and exclude unsupported or low-confidence checks from the score with a clear explanation. Keep deterministic measurements reproducible and AI judgments tied to quoted CV evidence.
- Use AI only for checks that need language understanding and for optional rewrites. Scoring and fact-preserving rewrites must not invent numbers, outcomes, employers, qualifications, or skills. Illustrative drafts may contain clearly labeled hypothetical details for the user to verify before applying. Show the proposed change beside the source and apply it only after the user approves it. Keep Resume Check usable when AI is disabled, unavailable, or rate-limited.
- Treat job tailoring as a separate, optional result that requires a user-provided job description. Show matched and missing requirements with CV evidence, and keep its score out of the general Resume Check score. After the builder is usable, add **Job Match** as a secondary tab. The lightweight tracker stores company, role, description, optional posting URL, status, and the CV checkpoint sent. Use manual entry and status updates. Leave LinkedIn import, the browser extension, automated job scraping, OCR, and full UI localization for future consideration.
- Do not infer protected traits, judge the truthfulness of a person’s claims, or deduct points for career breaks. Keep date consistency and role evidence grounded in visible CV data; label uncertainty and ask the user rather than turning a guess into a finding.

- Add a **Cover Letter** action alongside Job Match. Draft a letter for the saved job description using the selected CV version and its documented experience. Let the user review, edit, and save the draft with the job. AI-assisted drafting is optional and follows the same consent and review flow as CV rewrites. Manual editing remains available.

## Implementation milestones

1. **Foundation and document prototype.** Set up the workspace, private owner access, PostgreSQL migrations, and a thin end-to-end document slice. Prove A4 pagination, selectable text, photo rendering, and Cyrillic fixtures in PDF and DOCX. Test a long entry crossing pages before building the full designer.
2. **Library and versioned CMS.** Build dashboard, library CRUD, the empty-Library prompt for **New resume**, CV editing, selections, reordering, autosave, duplication, explicit library sync, and checkpoint restore. Verify that two CVs can use the same library entry with different wording and selections.
3. **Design and preview.** Ship the 24 layouts, photo controls, design presets and overrides, automatic pagination, and section page breaks. Verify changes in the desktop split pane and mobile preview.
4. **Import, export, and Resume Check.** Ship PDF and DOCX import review, PDF and DOCX downloads, format-aware diagnostics, optional AI rewrites, and the full explainable Resume Check report. Validate its scoring and recommendations against representative fixtures, validate export round trips and reading order, and rehearse a backup restore before deploying the private builder.
5. **Simple job tools.** Add manual job records, optional Job Match and CV tailoring, tailored cover letter drafts, and a sent-checkpoint link. Verify that the letter uses the selected CV and job description and that later edits preserve the historical application record.

The core release is complete when you can import an existing CV, reuse its content in two independently styled CVs, preview and export both formats, review and act on an explainable Resume Check report, and reopen the same drafts on another device. See [ARCHITECTURE.md](ARCHITECTURE.md) for the technical design and [AGENTS.md](AGENTS.md) for repository conventions.

## Milestone 4 progress

- The pre-AI implementation includes private PDF and DOCX extraction, editable import review with original text and link destinations, and an atomic reviewed CV import with optional Library entries. Ambiguous content remains visible for manual placement. Uploads are held in memory, with a 1 MB file limit, 30 PDF pages, bounded archive expansion, and a 15-second parser deadline. Parsing runs in a separate process to contain native parser failures on Windows.
- Resume Check now uses rubric 2 with anchored 0–5 ratings, weighted category scores, expandable category navigation, evidence details, editor links, an accessible score arc, and saved report history. The previous complete report remains visible during new runs and failures. Persisted real stages survive navigation; interrupted runs become actionable failures after an API restart. Earlier rubric 1 reports remain stored for compatibility but are hidden from the editor. Word geometry remains unassessed. Weights and thresholds are provisional; broader labeled-fixture calibration and physical-device release checks remain required before claiming release readiness.
- Verification covers both supplied CVs privately, text and hyperlink round trips, absent contact fields, synthetic atomicity and conflict paths, desktop Chromium, mobile WebKit, and a PostgreSQL backup restored into a separate verification database. The supplied CVs remain outside repository fixtures. Microsoft Word rendered both test exports with three populated pages, while the corresponding PDF exports have two pages.
- The owner selected Groq’s free tier with `openai/gpt-oss-120b`. Optional language checks now use exact-excerpt consent, bounded batches, strict structured output, source-evidence validation, confidence exclusions, and graceful provider failure. They assess supporting detail, scope/contribution, and clarity; deterministic checks remain independent. Analysis never changes CV text. The explicit rewrite flow now previews the affected sentence or bullet and reviewed context, asks for missing facts when needed, offers Before/After approval, and applies with revision and field-value protection plus a recovery checkpoint. Applied changes mark the report stale; the user chooses when to rerun. Broader labeled-fixture calibration and release rehearsal remain required. Job-specific matching remains Milestone 5.

### Remaining Milestone 4: entry and column reading order

This is part of the Resume Check release checks, before Milestone 5. The current implementation verifies heading sequence only; it does not verify which entry a paragraph belongs to or whether text from adjacent columns is interleaved. Do not mark this part of Milestone 4 complete or score it until supported measurements exist.

- First build a capability spike against the installed PDF.js version and the actual Chromium-generated PDF. Capture per-page text runs, coordinates, writing direction, marked-content IDs and the structure tree when available. Compare content-stream order and tagged logical order separately; tags can describe a different order from extracted text. [W3C PDF3](https://www.w3.org/WAI/WCAG22/Techniques/pdf/PDF3), [PDF.js API](https://mozilla.github.io/pdf.js/api/draft/api.js.html), [PDF.js maintainers on extraction versus structure order](https://github.com/mozilla/pdf.js/issues/14493).
- Generate expected entry, paragraph and bullet sequences from the same resolved CV used for export. Carry stable renderer-side entry identifiers and measured page/column regions; map them to extracted runs using text, geometry and marked-content structure. Do not assume DOM IDs automatically become PDF content IDs.
- Ship single-column entry/bullet sequencing first, then supported multi-column layouts, sidebars and work-project tables. Detect cross-column interleaving and separation of a title from its own description, including entries spanning pages. Sorting every run by vertical position alone must not be treated as a reliable reading-order fix.
- Add synthetic, labeled fixtures with identical heading order but swapped entries, interleaved columns, repeated titles, missing or incomplete tags, nested lists, multi-page entries and Cyrillic text. Verify extraction and tag-tree results independently. Ambiguous alignment, duplicate text or unsupported layouts stay explicitly unassessed instead of passing or failing by guesswork.
- Before enabling the criterion, calibrate coverage/confidence thresholds against these fixtures, show the affected entry/page evidence, version the engine, and verify all 24 layouts for both extraction order and actual visual order. Keep unsupported Word geometry separate. The release checklist must record supported layouts and remaining limitations.

- Live Groq checks on synthetic weak and strong CVs during the 2.1 calibration initially scored 65 and 100. After criterion-weight and review-boundary corrections, the repeated check scored 52 and 100. The final weak fixture received three supported AI ratings of 0–2/5 and five attention findings; one unsupported AI judgment was excluded. The strong fixture passed the assessed checks. Both temporary CVs and test sessions were removed after each run. These smoke checks are not a broad statistical calibration or a claim that a 100 score proves a perfect CV.

## Future authentication

- The current private release uses Google sign-in for the owner account. In a later milestone, integrate Clerk for email and password sign-in, password reset, and email one-time passwords (OTP). Link the existing Google identity to the same Ogma owner record so the owner keeps access to their saved resumes when switching sign-in methods.

## Future implementations

### Animation and motion polish

- Schedule a dedicated motion-polish phase after the functional roadmap is complete and release readiness is verified. Keep the current functional milestones focused on their product outcomes, with the existing immediate-feedback and accessibility requirements continuing to apply.
- Follow **Animation & Motion Design Preferences** in [AGENTS.md](AGENTS.md). Inspect existing interactions and architecture, establish reusable motion configuration where needed, and coordinate component transitions with surrounding layout changes. Cover dialogs and backdrops, expanding content, controls, lists, notifications, navigation, gestures, and useful scroll-related interactions.
- Verify interruption and rapid state changes, synchronized compound interactions, desktop and mobile behavior, keyboard and touch access, reduced-motion and transparency preferences, and performance. Choose implementation tools within that phase according to the existing stack and actual interaction requirements.

### Shared client caching follow-up

- Use TanStack Query for reusable reads across the dashboard, Library, editor catalog, history, saved page counts, and saved thumbnails. Centralize policies and invalidation; preserve unsaved editing and ordered writes. Hydrate server-loaded lists, retain memory across internal navigation, clear it on sign-out, and keep private data out of persistent caches.
- Keep formatting centralized and render Last edited consistently across hydration with timezone-aware relative labels and a live client clock.

## Future milestone: multi-user access and AI allowances

After the private builder release, add Clerk authentication for multiple users and configurable weekly allowances on AI Resume Check runs. Enforce the allowance on the server with concurrency-safe accounting and show the remaining runs and reset time clearly. Give the owner a server-assigned superuser exemption from the product quota. Provider rate limits still apply. Until this milestone, the private owner has no weekly usage allowance. Do not restrict resume coverage to a fixed number of text selections; review all supported writing in paced batches.

### Resume Check reliability and revision visibility

- Completed: retain the original report scrolling, collapse 100% categories by default and expand categories below 100%. Remove the redundant Suggested heading. Add concise AI reviewer notes in existing batch responses, context-aware rewrite explanations and editable hypothetical examples, optional follow-up details alongside supported rewrites, and readable consent passages. Replace positioned document bullets with native markers to preserve mixed paragraph/list extraction order; retain broader reading-order measurement as a separate release requirement.

- Completed: replace the AI findings array with required per-check response slots; resolve whitespace-only evidence differences to original source text; repair supported imported bullet continuations; preserve exact exclusion reasons and per-batch coverage. Add synthetic regressions for malformed slots, changed claims, imported root-paragraph wraps and unchanged neighboring content. Broader fixture calibration remains a release requirement.

- Completed: persist safe AI failure categories and request counts; distinguish provider limits, access/configuration errors, network/timeouts, malformed/truncated responses, unverified feedback, and insufficient evidence. Show semantic red incomplete-review messaging and clearly scoped Non-AI score / Partial score labels. Old reports without a reason remain readable and explicitly unknown.
- Completed: preserve valid findings when one judgment is rejected, continue after a localized model-output failure, and size batches by expected judgments/output instead of assuming three calls per CV. All approved writing remains included; provider POSTs are not automatically retried.
- Completed: move AI workflow under `resumes/ai/`, centralize both prompts, remove provider-specific presentation naming, and show the acknowledged revision in the editor header and resume list.
- Verification uses synthetic transport errors, invalid evidence, incomplete output, multiple batches and scripts, legacy metadata, and desktop/mobile UI. A live synthetic run completed twelve judgments over two requests with no issues. The precise cause of the earlier saved all-skipped report cannot be recovered because that engine discarded it; do not backfill a guessed reason.

### Complete-entry review coverage

- Completed: replace character chunks and representative quotations with complete per-bullet/passage judgments, full entry context, source-bound evidence, stable source ordering and grouped report navigation. Technical batches do not define scoring units. Keep normal entries together and repeat context when a large entry needs multiple response batches.
- Completed: share imported paragraph-flow repair across preview, PDF, Word and review; verify native Select All and Copy from the editor preview; simplify root URL labels without changing destinations.
- Rubric guidance follows the Harvard, Teal and Enhancv sources linked in ARCHITECTURE.md. Preserve useful qualitative evidence while identifying vague claims and opportunities for documented quantification. Do not tune scores to please one user or force every resume below 100.
- Live synthetic smoke calibration assessed eighteen judgments in one request: deliberately vague bullets averaged 1.33/5, concrete supported bullets 5/5. This is a smoke check, not broad statistical calibration.
- Completed: engine 3.1 prevents contradictory score/observation pairs with criterion-specific combined assessment values and performs one targeted re-assessment of rejected slots while preserving valid feedback. Service outages and genuinely unsupported judgments remain explicit. A live structured-output check completed all eighteen judgments without exclusions.
- Completed: saved stage/count progress drives an accessible 0–100 bar with reviewed/current section counts, waiting/recovery status, refresh restoration and reduced-motion support. Percentages represent milestones, not estimated time.

### Instruction-driven resume drafts

- Completed: accept optional free-form rewrite instructions, including user-requested hypothetical examples. Return an AI draft and flag unsupported or changed details for review instead of blocking it on conservative fact verification. Keep those notes visible in Before/After confirmation; apply only the approved sentence or bullet, with a checkpoint.
- Completed: keep instructions editable before generation and after every result. Generation uses one provider call; drafting from unchanged current source remains available when only the scoring engine changed. Preserve owner, lock, source, expiry and revision checks.
