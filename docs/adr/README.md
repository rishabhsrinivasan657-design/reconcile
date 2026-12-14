# Architecture Decision Records

One file per significant decision: `NNNN-short-title.md`, using
[`../templates/adr.md`](../templates/adr.md). ADRs are **never edited after
acceptance**. To change a decision, write a new ADR that supersedes the old
one and update the old one's status line.

| # | Decision | Status |
|---|---|---|
| [0001](0001-monorepo-with-pure-core.md) | pnpm monorepo with a pure `core` package | Accepted |
| [0002](0002-llm-provider-interface.md) | LLM behind a provider interface with a shared rate limiter and response cache | Accepted (adapters part superseded by 0010) |
| [0003](0003-deterministic-first-matching.md) | Deterministic rules first; LLM only for fuzzy description matching | Accepted |
| [0004](0004-money-as-decimal.md) | Money as decimals, never floats | Accepted |
| [0005](0005-append-only-audit-log.md) | Append-only audit log enforced by a Postgres trigger | Accepted |
| [0006](0006-evals-synthetic-golden-set.md) | Seeded synthetic golden set, replay-mode CI, 2-point regression gate | Accepted |
| [0007](0007-pdf-rendering-and-scans.md) | Render PDFs with pdfkit; scans via pdfjs + @napi-rs/canvas | Accepted |
| [0008](0008-generator-truth-from-planted-errors.md) | Answer key from planted errors; curated data instead of Faker | Accepted |
| [0009](0009-baseline-fuzzy-matcher.md) | Non-AI text-similarity matcher as the fuzzy baseline | Accepted |
| [0010](0010-langchain-provider-switching.md) | LangChain.js for provider switching, under our own client | Accepted |
| [0011](0011-api-worker-queue.md) | An API for quick answers, a worker for slow work, a queue between them | Accepted |
| [0012](0012-website-stack.md) | Website: Next.js, design tokens, Radix primitives, generated API client | Accepted |
| [0013](0013-live-updates.md) | Live updates through Redis announcements and server-sent events | Accepted |
| [0014](0014-mcp-through-the-api.md) | The AI-assistant connector reads through the API, using a shared typed client | Accepted |
| [0015](0015-one-server-behind-cloudfront.md) | Deploy: one small server running the Compose stack, behind CloudFront | Accepted |
| [0016](0016-demo-password-for-changes.md) | A shared demo password for changes on the live site | Accepted |
| [0017](0017-add-up-quantities-per-order-item.md) | Add up quantities per ordered item; the last billed units are the extra ones | Proposed |
