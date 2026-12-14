# M8: A tougher test. Requirements

- **Status:** Approved 2026-12-14 (Q1: A, the bigger test and the new situations, with fixes)
- **Links to the PRD:** US-01, US-02, US-06 · FR-07, FR-09, FR-15, FR-16 · backlog B-02 (several deliveries per order)
- **Release when done:** v1.1.0

## In one sentence

Grow the test from 17 planted problems to more than 750, add real-life situations the test has
never covered, and fix the ones Reconcile gets wrong today.

## Why

The scoreboard says 100%, but it rests on 20 sets of documents with 17 problems, two to four of
each type. One mistake would move a type's score by 25 to 50 points, so the 100% tells us little.

A trial on 2026-12-14 (throwaway, no AI calls) checked what a bigger test would show.

**More of the same problems.** Two fresh batches of 300 sets, 768 expected problems in all:
all 768 were found, with the right dollar amounts, plus **14 false alarms**. All 14 were invoice or
order lines left unpaired. This used word matching only. With the AI helping to pair lines, as the
real system does, the number may be lower.

**New situations.** Small hand-made examples showed real gaps:

| Situation | What Reconcile does today | Right answer |
|---|---|---|
| An order billed on two invoices, the second billing 4 units too many at $8 | Ignores the second invoice; the **$32 overcharge is missed** | Flag $32 |
| An order delivered in two trucks (6, then 4) | Reads only the first delivery; falsely reports $52 short | No problem |
| The same item split over two invoice lines (5 + 5) | Calls the second line unknown ($25 false alarm) | No problem |
| Two separate orders that happen to cost the same | Calls the second invoice a duplicate ($130 false alarm) | No problem |

The first row matters most: money is missed without a warning, although the PRD already says an
order can have several invoices (assumption A6).

## What "done" means (acceptance criteria)

### A. A much bigger test
- [ ] **AC-1 Size.** A new "large" test has at least 500 sets and 750 expected problems, with at
  least 50 of each of the seven problem types.
- [ ] **AC-2 Free and fast.** It runs on every pull request in under a minute, with no AI calls. It
  checks the matching using the answer keys' values, so no documents need to be read.
- [ ] **AC-3 Bigger AI-read test.** The test where the AI really reads the documents grows from 20
  to 40 sets, with at least 50 expected problems. Reading the new ones uses the free Gemini
  allowance once; the answers are saved, so later runs are free.

### B. New situations
- [ ] **AC-4 Several invoices per order.** Quantities are added up across invoices before
  comparing. Two equal halves of an order are not called duplicates.
- [ ] **AC-5 Several deliveries per order.** Quantities are added up across receiving reports.
- [ ] **AC-6 Same item on several lines.** Repeated lines for one item are added up.
- [ ] **AC-7 Same total, different order.** Two invoices with the same total, different numbers, and
  different, separately fulfilled orders are not duplicates. A true resend with a new number still is.
- [ ] **AC-8 Two problems on one line.** For example, short *and* overpriced. Each is reported with
  the right amount and no dollar is counted twice.
- [ ] **AC-9 In the test.** The large test has at least 30 sets of each situation in AC-4 to AC-8,
  including harmless versions where the right answer is "no problem". The AI-read test has at least 2.
- [ ] **AC-10 On the website.** An order with several invoices or deliveries shows all of them, and
  each problem links to the documents it came from.

### C. Honest results
- [ ] **AC-11 Nothing hidden.** The README shows counts (found, missed, false alarms), not just
  percentages. Any miss that remains is listed with its reason. The test is not made easier to reach 100%.
- [ ] **AC-12 Guarded.** The large test has a saved baseline, and a pull request fails if any score
  drops more than 2 points.

## Not in M8
- Converting units, such as cases to eaches (B-03): needs pack sizes we don't have.
- Surprise charges, such as freight nobody agreed to: orders don't state agreed freight, so there is
  nothing to compare against yet. To be added to the backlog.
- Store deductions (B-01).

## Things we're assuming
- No new problem types; the seven existing ones cover these situations.
- The test documents stay made-up, so even 750 problems don't prove accuracy on real paperwork.
- "Update it on GitHub" means a pull request you approve before merging. The live AWS site is not touched.

## Question

- **Q1. How far should this go?**
  - **A: Bigger test and the new situations, with fixes** (everything above).
  - **B: Bigger test only** (AC-1 to AC-3, AC-11, AC-12). Quicker, but the missed $32 stays.
  - *I recommend A*: the bigger test mostly repeats what already works; the new situations are where
    Reconcile is wrong. **Answer: A.**
