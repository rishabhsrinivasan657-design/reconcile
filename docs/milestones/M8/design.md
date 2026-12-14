# M8: A tougher test. Design

- **Status:** Draft, waiting for approval
- **Builds:** AC-1 … AC-12 from [`requirements.md`](requirements.md)
- **New decision record:** [ADR-0017](../../adr/0017-add-up-quantities-per-order-item.md) (add up
  quantities per ordered item)

## 1. The big picture

Today every part of Reconcile, from the matcher to the website, assumes that one ordered item has
**one** delivery line and **one** invoice line. All the new situations break that assumption.

The main change: for each item on the order, collect **all** its delivery lines and **all** its
invoice lines, add each side up, then apply the same rules as now. With one delivery and one
invoice, the result is exactly what it is today.

## 2. The rules

**Working out the money.** Invoices can carry different prices, so we must decide *which* units are
the extra ones. Units are counted in invoice date order, and the extra ones are the **last** billed.

> Ordered 10 at $8, received 10. Invoice A bills 6 at $8; invoice B bills 8 at $9.
> That is 14 billed, 4 too many. The last 4 are on B: 4 × $9 = **$36**.
> B's other 4 units were received but cost $1 too much: **$4**.
> Check: billed $120, fair price $80, difference $40 = $36 + $4. No dollar is counted twice.

A wrong price is reported per invoice line, so an overcharge on one invoice can't hide behind an
undercharge on another.

**Repeated lines.** Each document is paired with the order one-to-one first, as today. A leftover
line with the same item code as an already paired line then joins it. Without a code, the
description and unit must be identical.

**Is it a duplicate invoice?** Same supplier and same invoice number: yes, as today. With a
*different* number but the same total within 45 days, we now look closer:

| Case | Duplicate? |
|---|---|
| For a different order, which has its own order and delivery documents | No |
| For a different order, with either document missing | Yes, as today |
| For the same order, and at least half of its units were received and not yet billed | No, a split bill |
| For the same order, and less than half were | Yes, a resend with a new number |

**The same delivery report uploaded twice** (same receipt number) is counted once, with a note.
Without this, adding up deliveries would double the stock and hide real shortages.

**A missing document** puts the total of *all* the order's non-duplicate invoices at risk.

## 3. What changes where

| Part | Change |
|---|---|
| `packages/core` | The matcher rules above. A match holds one order line plus lists of delivery and invoice lines |
| `packages/db` | `LineMatch`: the single delivery and invoice columns become lists. The migration copies existing matches over, so nothing is lost |
| `packages/pipeline` | Also loads the supplier's other orders and deliveries (needed for the duplicate check), but only matches the order it was asked about, so there are no extra AI calls |
| `apps/api`, `packages/api-client` | Order, problem, and short-shipment answers return lists of lines. The typed client is regenerated |
| `apps/web` | Order and problem pages show the sum and its parts: "10 (6 + 4)", with a link to each document |
| `packages/mcp` | `explain_match` and `find_short_shipments` report the summed quantities and their parts |
| `packages/generator` | New situations (section 4) |
| `evals` | The large test and a counts table (section 5) |

**People's decisions are safe.** A problem keeps its identity while the same lines are involved.
When a new delivery or invoice changes the facts, the problem is recalculated and opens as new, so
an old approval never covers a new amount. The history keeps the old decision.

## 4. New made-up documents

| Planted situation | Harmless version | Version with a problem |
|---|---|---|
| `split_invoice` | Two invoices add up to the order (including equal halves) | The second bills too many |
| `split_delivery` | Two deliveries add up to the order | Units are still missing after the second |
| `repeated_line` | The same item on two invoice lines, adding up correctly | The two lines together bill too many |
| `repeat_order` | The same goods ordered again weeks later: same total, different order | — |
| `resent_new_number` | — | A true resend under a new number |
| `two_problems` | — | Short and overpriced, or over-delivered and overpriced, on one line |

- The answer key works out its amounts with **its own code**, separate from the matcher (ADR-0008),
  so each can catch the other's mistakes.
- The new situations use their own random stream and are off by default. The existing 20 sets stay
  **byte-for-byte the same**, so their 60 saved AI answers still work.

## 5. The tests

| Test | Size | Documents read by AI? | Runs on |
|---|---|---|---|
| `match`, `extract`, `e2e` (existing) | 20 → **40 sets**, at least 50 problems | Yes, from saved answers | every pull request |
| `large` (new) | **600 sets**, at least 750 problems | No | every pull request |

- **The large test is built in memory** from a fixed seed, without drawing PDFs, so there's nothing
  to store. A check confirms that the in-memory values equal those from drawn documents.
- It pairs lines by **word matching only**, because AI pairing at this size would use up the free
  allowance. Expect a few false alarms that the real system may avoid. The README will say so.
- **The minimum sizes are tested**: the build fails if a later change leaves too few of any type.
- The scoreboard prints found, missed, and false-alarm counts, and lists every mistake.
- **Reading the 20 new sets** takes about 70 to 80 AI calls, within the planned limit of 250 a day.
  If the free allowance runs out, the run resumes later from what's saved.

## 6. Build order

1. Make the answer keys and scoring understand several documents per order.
2. Add the new situations and the large test. **Record the failing scores first**, as the "before" picture.
3. Fix the matcher, one situation at a time, test first.
4. Update the database, API, website, and AI-assistant connector.
5. Read the 20 new sets with the AI, save new baselines, and update the README, PRD, and changelog.

## 7. Risks

| Risk | What we do about it |
|---|---|
| A real duplicate is mistaken for a split bill | The extra units are still flagged as billed but not received, so the money is caught under another name |
| An invoice arrives before the second truck | It shows as short until the delivery report is uploaded, then clears by itself |
| The saved AI answers stop matching | A test compares the existing 60 documents with their saved fingerprints |
| Scores fall below 100% | That's expected and useful. Remaining mistakes are listed, not hidden (AC-11) |

**Known limits (to the backlog):** an order that lists the *same item twice* is still paired line by
line, as today. A second invoice with a *misread order number* isn't joined to its order
automatically; it's reported as missing its order.

## 8. Test plan
See [`test-plan.md`](test-plan.md).
