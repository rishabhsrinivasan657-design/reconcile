# M8: A tougher test. Test plan

Written now, checked off in the Testing phase.

## How each criterion gets checked

| AC | How we check it | Kind | Result |
|---|---|---|---|
| AC-1 Size | A test counts the large test: at least 500 sets, 750 problems, and 50 of each type | unit | ⬜ |
| AC-2 Free and fast | CI runs the large test with no AI key; its time in the CI log is under a minute | eval | ⬜ |
| AC-3 Bigger AI-read test | 40 sets and at least 50 expected problems; all three existing stages pass from saved answers | eval | ⬜ |
| AC-4 Several invoices | The missed $32 example is flagged; the $36 + $4 example is exact; equal halves raise nothing | unit | ⬜ |
| AC-5 Several deliveries | 6 + 4 raises nothing; 6 + 3 is one short; the same report twice counts once | unit | ⬜ |
| AC-6 Repeated lines | 5 + 5 raises nothing; 5 + 7 is two too many; also without item codes | unit | ⬜ |
| AC-7 Same total | Two fulfilled orders raise nothing; a resend with a new number is a duplicate; all four table rows | unit | ⬜ |
| AC-8 Two problems | Each pair of problems has the right amounts, and together they equal billed minus fair price | unit | ⬜ |
| AC-9 In the test | Counts: at least 30 sets per situation in the large test, at least 2 in the AI-read test, harmless versions included | unit | ⬜ |
| AC-10 Website | Upload a split order: the pages show the sum, the parts, and a link to each document | integration, manual | ⬜ |
| AC-11 Nothing hidden | The README counts match the saved results; every remaining mistake is listed with a reason | manual | ⬜ |
| AC-12 Guarded | Break a rule on purpose: the large test's check fails | manual | ⬜ |

Also:
- The 60 existing documents keep the same fingerprints.
- The database migration keeps existing matches and decisions.
- The website's number equals the test's number for the same documents (the existing
  pipeline-equals-eval test, extended to the new sets).

## Scoreboard
The large test (600 sets, 771 expected problems), before and after the fixes:

| | Before (2026-12-14) | After |
|---|---|---|
| Found | 657 | |
| Missed | 114 | |
| False alarms | 505 | |
| Line pairs found | 84.1% | |

## Demo steps
1. `pnpm eval --stage large` shows found, missed, and false alarms.
2. `pnpm dev:demo`, then upload one split-invoice set and open its order page.

## Results
Filled in during the Testing phase.
