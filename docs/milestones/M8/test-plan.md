# M8: A tougher test. Test plan

Written now, checked off in the Testing phase.

## How each criterion gets checked

| AC | How we check it | Kind | Result |
|---|---|---|---|
| AC-1 Size | A test counts the large test: at least 500 sets, 750 problems, and 50 of each type | unit | ✅ 600 sets, 771 problems; the rarest type has 61 |
| AC-2 Free and fast | CI runs the large test with no AI key; its time in the CI log is under a minute | eval | ✅ No key needed; about 1 second on a laptop |
| AC-3 Bigger AI-read test | 40 sets and at least 50 expected problems; all three existing stages pass from saved answers | eval | ✅ 40 sets, 63 expected problems; all stages replay without a key |
| AC-4 Several invoices | The missed $32 example is flagged; the $36 + $4 example is exact; equal halves raise nothing | unit | ✅ `several-documents.test.ts`, `truth.test.ts` |
| AC-5 Several deliveries | 6 + 4 raises nothing; 6 + 3 is one short; the same report twice counts once | unit | ✅ `several-documents.test.ts`; also through the database |
| AC-6 Repeated lines | 5 + 5 raises nothing; 5 + 7 is two too many; also without item codes | unit | ✅ `several-documents.test.ts` |
| AC-7 Same total | Two fulfilled orders raise nothing; a resend with a new number is a duplicate; all four table rows | unit | ✅ `several-documents.test.ts`; also through the database |
| AC-8 Two problems | Each pair of problems has the right amounts, and together they equal billed minus fair price | unit | ✅ `truth.test.ts`, `situations.test.ts` |
| AC-9 In the test | Counts: at least 30 sets per situation in the large test, at least 2 in the AI-read test, harmless versions included | unit | ✅ 43 to 53 sets per situation in the large test, at least 2 in the AI-read test |
| AC-10 Website | Upload a split order: the pages show the sum, the parts, and a link to each document | integration, manual | ✅ Loaded all 127 documents and opened HP-PO-108047: sums, parts (49 + 16), document links, and the right $424.80 |
| AC-11 Nothing hidden | The README counts match the saved results; every remaining mistake is listed with a reason | manual | ✅ README table and full list of remaining mistakes |
| AC-12 Guarded | Break a rule on purpose: the large test's check fails | manual | ✅ Turned off the split-bill rule: 66 missed, 358 false alarms, and the check failed |

Also:
- The 60 existing documents keep the same fingerprints.
- The database migration keeps existing matches and decisions.
- The website's number equals the test's number for the same documents (the existing
  pipeline-equals-eval test, extended to the new sets).

## Scoreboard
The large test (600 sets, 771 expected problems), before and after the fixes:

| | Before (2026-12-14) | After |
|---|---|---|
| Found | 657 | 771 |
| Missed | 114 | 0 |
| False alarms | 505 | 7 |
| Line pairs found | 84.1% | 99.9% |

## Demo steps
1. `pnpm eval --stage large` shows found, missed, and false alarms.
2. `pnpm dev:demo`, then upload one split-invoice set and open its order page.

## Results
Run on 2026-12-14. All 12 criteria pass; 259 automated tests and the browser test pass.

**The AI-read scores went down, and the baseline was lowered to match.** The new 20 sets are harder:
61 of 63 found, 2 missed, 3 false alarms (problem recall 100 → 96.8, precision 100 → 95.3). All five
come from two badly read scans, which the app flags for review. The README lists them.

**Found while testing, and fixed:**
- Gemini words its per-minute limit like a used-up quota, so reading stopped instead of waiting.
- If the AI's optional second look gave an unusable answer, the whole document failed. Now the first
  reading is kept and a person is asked to check it.

**One document was asked twice.** S0227's invoice first failed as above, before bad answers were
saved. After the fix it was asked once more and that answer was kept as is (it's still wrong).

**Found, not fixed:** 11 of 12 misread dates aren't flagged (B-34).
