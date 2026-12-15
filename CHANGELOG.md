# Changelog

All notable changes are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

M8: a tougher test.

### Added
- **Large test:** 600 sets with 771 expected problems, built in memory on every pull request (no AI, about a second). Reports show found, missed, and false alarms.
- **New situations:** split invoices, split deliveries, repeated lines, repeat orders, bills resent under a new number, two problems on one line, and harmless versions of them.
- The AI-read test grew from 20 to 40 sets (17 to 63 expected problems).
- Orders, problems, the API, and the AI-assistant connector show every delivery and invoice and how they add up.

### Changed
- Quantities are added up over all deliveries and invoices of an order (ADR-0017). In the API, `rr` and `invoice` in line matches and comparisons are now lists.
- Eval baseline lowered for the AI-read stages: the new sets are harder (61 of 63 found, 3 false alarms).

### Fixed
- Overcharges on a second invoice were missed; split deliveries, repeated lines, and repeat orders raised false alarms. On the large test: 114 missed → 0, 505 false alarms → 7.
- Gemini's per-minute limit is waited out instead of stopping the run.
- An unusable second AI reading no longer discards the first one.

## [1.0.0] - 2026-10-18

M7: deploy to AWS ([PR #8](https://github.com/rishabhsrinivasan657-design/reconcile/pull/8)). With this, every milestone in the plan (M0–M7) is done: Reconcile reads purchase orders, receiving reports, and invoices with AI, matches them, explains every problem, lets a person decide, answers an AI assistant's questions, and runs online for $0.

### Added
- **One command up, one command down:** `pnpm deploy:up` creates the AWS setup with Terraform (you confirm the plan), deploys the current commit, smoke-tests the live site, and prints the link; `pnpm deploy:down` deletes everything and checks nothing billable is left. Also `deploy:smoke` and `deploy:leftovers`.
- **Infrastructure** (`infra/`):
  - one Free-plan-eligible `t4g.small` server running the same containers as local development, behind CloudFront for free HTTPS
  - HTTP only from CloudFront, with a secret header; no SSH (Session Manager)
  - generated secrets in the parameter store
  - two free budget alarms (real charges, credit burn)
  - about $17.50 a month of Free plan credits
- **Production containers** (`deploy/`): one image for API, worker, and website; Caddy in front; an update script that migrates, applies permissions, seeds, and loads the demo data once.
- **Demo password for changes:** anyone can look around the live site; uploads, decisions, and corrections need the password ("Unlock changes"). Off locally.
- **Audit log, part 2:** in the cloud the app's database user can't update, delete, or truncate history.
- **Demo mode:** the live site reads only the sample documents (recorded AI answers); other files get a clear message, now shown on the upload page.
- CI job **Infrastructure checks** (terraform fmt/validate, shellcheck; no credentials).

### Results
- All 13 M7 criteria pass on a real AWS Free-plan account: deploy, update (data kept), teardown (nothing left), and deploy again.
- 212 tests; CI green on all six checks; the eval scoreboard is unchanged (match and e2e 100).

## [0.7.0] - 2026-10-18

M6: the AI-assistant connector ([PR #7](https://github.com/rishabhsrinivasan657-design/reconcile/pull/7)).

### Added
- **MCP server** (`packages/mcp`) so AI assistants like Claude can answer questions about
  purchase orders, with six **read-only** tools: `list_exceptions`, `explain_match`,
  `find_short_shipments`, `get_audit_trail`, `get_overview`, `find_purchase_orders`.
  - Each answer: a plain-English summary plus structured data, exact money, and website links.
  - Document and human text is `«quoted»` in summaries and named in a `notice` in structured
    answers, and the server tells assistants to treat it as data, never as instructions.
  - Lists cap at 50 with "showing x of y"; a stopped API or an unknown PO gives a helpful error.
- **Connect in one step:** the repo's `.mcp.json` offers the connector to Claude Code; README steps
  for other folders and for Claude Desktop. A plain-Node launcher starts it from any folder.
- **API:** `GET /short-shipments` (short-shipped lines by receiving date, with money at risk).
- **Shared typed API client** (`packages/api-client`), used by the website and the connector.
- A recorded Claude Code conversation answering the PRD's four questions (`docs/milestones/M6/demo.md`).

### Changed
- The connector reads through the API, not the database (ADR-0014); the architecture is updated.

### Results
- 201 tests, including an end-to-end test that starts the connector as its own program;
  short-shipments match the answer keys; the eval scoreboard is unchanged.

## [0.6.0] - 2026-10-18

M5: the website ([PR #6](https://github.com/rishabhsrinivasan657-design/reconcile/pull/6)).

### Added
- **Website** (`apps/web`, Next.js 16) in the "Ledger" look, with light and dark themes:
  - **Overview:** money at risk, where it is, PO counts, AI cost and speed, recent activity.
  - **Problems:** costliest first; the PO, receipt, and invoice lines side by side with the
    differences written out; approve, dispute, or write off with a required note.
  - **POs:** documents, how each line was paired (SKU, wording, or AI with its reason), and the
    full history in plain sentences.
  - **Document:** the page image with a box over every field the AI read, its confidence, and
    field corrections that re-match the PO.
  - **Review** and **Upload** (files move through uploaded → reading → ready → matched, live).
  - Keyboard shortcuts (`?` lists them), search (`/`), and designed loading, empty, and error states.
- **API:** decide on a problem, correct a field, PO history, overview numbers, review list, page
  images, live feed (server-sent events), and the signed-in user.
- **Live updates:** the worker and API announce changes over Redis; browsers refresh only what changed.
- **Style guide** (`docs/style-guide.md`) and a typed API client generated from the API's manual.
- **Browser test** (`pnpm test:e2e`, Playwright with axe accessibility checks), now a required CI check.
- `pnpm dev` also starts the website; `pnpm dev:demo` runs everything on the recorded AI answers.

### Changed
- Problems carry their vendor and latest decision and can be sorted by impact; a problem's detail
  includes the involved lines from every document.
- A PO grouped with a misread PO number shows that PO's documents and lines, and the misread PO
  says where it was grouped.

### Fixed
- An empty key line in `.env` (as in `.env.example`) no longer stops the worker in replay mode.

### Results
- Lighthouse (desktop): accessibility 100, performance 96–99 on every page.
- 188 tests; the eval scoreboard is unchanged (match and e2e 100).

## [0.5.0] - 2026-10-17

M4: Reconcile runs as a backend service ([PR #5](https://github.com/rishabhsrinivasan657-design/reconcile/pull/5)).

### Added
- **Upload API** (`apps/api`, Fastify): upload PDF/PNG/JPEG (duplicates recognized by fingerprint),
  read documents, PO sets, and problems; standard error replies; live manual at `/docs`.
- **Background worker** (`apps/worker`, BullMQ on Redis): "read this document" and "match this PO"
  jobs; one AI speed limit shared by all workers; a 7-day wait before reporting a missing document;
  re-matching creates a new version and carries human decisions over.
- **Shared toolbox** (`packages/pipeline`): storage, upload, read, match, history log.
- **Misread PO numbers** (B-17): a PO number one character off is grouped with the same vendor's PO
  and labeled for review.
- **AI line pairing** (`fuzzy.v1`) with `text`, `llm`, and `hybrid` strategies; `pnpm eval --fuzzy`
  compares them. Hybrid is the default (chosen by the eval).
- Generator 0.5.0: invoices that use the vendor's own product names (no SKU, no brand).
- `pnpm dev` starts the API and the worker together.

### Changed
- `matchDocuments` is asynchronous (so the AI can plug in).
- Database: PO set status, provisional flag, notes, and grace-period end; extraction review fields;
  carried-over exceptions.
- AI answers that stop early keep their complete part.

### Results (CI subset)
- e2e exception precision / recall 100 / 100 (was 84.2 / 94.1); extract field F1 99.8.
- All 20 CI sets through the real API and worker give exactly the eval's answers.

## [0.4.0] - 2026-10-17

M3: LLM client and extraction ([PR #4](https://github.com/rishabhsrinivasan657-design/reconcile/pull/4)).

### Added
- `packages/llm`: LangChain.js providers (Gemini default, Groq, OpenAI, Anthropic, Ollama) behind
  our own client: response cache, replay mode, request and token rate limits, retries (none for
  billing/quota errors), a hard spend cap for paid providers, and an `LlmCall` log (ADR-0010).
- `packages/extraction`: PDF/scan → typed document with per-field confidence and location;
  lenient parsing; money, date, and box normalization; math checks; a self-check retry when lines
  don't add up; review flag; hash-locked prompts (`extract.v2`, `extract.retry.v1`).
- `pnpm extract <file>`: read one document and print fields, confidence, review reasons, cost.
- Eval stages `extract` (field P/R/F1, PDF vs scan, location hit rate, review and catch rate,
  cost, latency) and `e2e` (read → match), replaying recorded answers in CI with no key.
- Generator 0.4.0: reworded SKU-less lines and SKU-less invoices (B-16).

### Changed
- Default LLM: Gemini free tier `gemini-3.5-flash-lite` (after OpenAI had no credit and Groq's
  free vision model capped output). `$0` constraint restored; paid providers stay capped.
- `evals/baseline.json` holds one baseline per stage; CI gates match, extract, and e2e.
- `LlmCall.documentRef` added; `LlmCall.costUsd` nullable.

### Results (CI subset)
- extract: field F1 99.9 (PDF 100.0, scans 99.7); e2e: link F1 97.4, exception P/R 84.2 / 94.1.

## [0.3.0] - 2026-10-17

M2: matching engine and eval harness ([PR #2](https://github.com/rishabhsrinivasan657-design/reconcile/pull/2)).

### Added
- Matching engine in `packages/core`: groups documents by PO, detects duplicate invoices
  (same number, or same total within 45 days), pairs lines by SKU and then by description
  with a non-AI text-similarity matcher (ADR-0009), and raises all 7 FR-09 exceptions with
  tolerances, count-once dollar amounts, and plain-English explanations.
- `ExtractedDocument` schema: the input shape M3's LLM extraction will produce.
- `pnpm eval`: scores grouping, line links, exceptions (per type), amounts, and latency
  against the answer keys; writes `evals/results/*.json` with every mistake.
- Baseline gate: `evals/baseline.json` plus `--check-baseline` fails on any drop over 2 points.
  A new CI job, "Evals (CI subset)", runs it on every PR.
- Generator 0.3.0: `price_noise` near-miss planted type (inside tolerance, no exception).

### Changed
- `main` is protected: merging needs lint/typecheck/docs, tests, and evals to pass.
- `pnpm generate:ci` draws its 20 sets from a 200-set pool; the CI subset was regenerated.

## [0.2.0] - 2026-10-16

M1: foundation and synthetic data ([PR #1](https://github.com/rishabhsrinivasan657-design/reconcile/pull/1)).

### Added
- pnpm monorepo (`packages/core`, `packages/db`, `packages/generator`, `evals`) with strict
  TypeScript 6, ESLint guardrails (pure core, deterministic generator), Prettier, Vitest.
- GitHub Actions CI: lint, format, typecheck, docs check, and tests against Postgres 17.
- Docker Compose for Postgres 17 (plus a test database) and Redis 8.
- Prisma 7 schema for every entity in the architecture, with money as `Decimal(14,4)`.
- Append-only `AuditEvent`: a database trigger rejects UPDATE and DELETE.
- Idempotent seed: 1 user, 15 vendors, 200 catalog items.
- Synthetic generator (`pnpm generate`): seeded, byte-deterministic POs, receiving reports,
  and invoices in 6 vendor layouts; 10 planted error types; PNG scans; `ground_truth.json`
  answer keys with field locations and FR-09 exceptions.
- Committed 20-set CI golden subset (`evals/golden-ci`, `pnpm generate:ci`).
- Diagrams rendered to PNG (`pnpm docs:diagrams`) with a CI freshness check.

### Changed
- PRD FR-09: each billed unit is counted once (short-ship vs. billed-not-received).
- M1 AC-12: added the "extra unordered invoice line" planted error.

## [0.1.0] - 2026-10-16

M0: requirements and design. Documentation only, no code.

### Added
- Project context (`CLAUDE.md`) and SDLC process.
- M0 requirements: PRD (12 user stories, 18 functional and 10 non-functional requirements), glossary, backlog, learning log.
- `QTY_BILLED_NOT_RECEIVED` exception type; informational short-ships (PRD decisions Q1, Q2).
- M0 design: architecture doc, ADRs 0001–0006, doc and PR templates.

[Unreleased]: https://github.com/rishabhsrinivasan657-design/reconcile/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/rishabhsrinivasan657-design/reconcile/compare/v0.7.0...v1.0.0
[0.7.0]: https://github.com/rishabhsrinivasan657-design/reconcile/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/rishabhsrinivasan657-design/reconcile/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/rishabhsrinivasan657-design/reconcile/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/rishabhsrinivasan657-design/reconcile/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/rishabhsrinivasan657-design/reconcile/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/rishabhsrinivasan657-design/reconcile/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/rishabhsrinivasan657-design/reconcile/releases/tag/v0.1.0
