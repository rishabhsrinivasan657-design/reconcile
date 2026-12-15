# ADR-0017: Add up quantities per ordered item, and treat the last billed units as the extra ones

- **Status:** Accepted (2026-12-14)
- **Date:** 2026-12-14
- **Requirements:** FR-07, FR-09 · M8 AC-4 to AC-8 · changes PRD assumption A6

## Context
The matcher uses one receiving report and one invoice per order and ignores the rest. An
overcharge on a second invoice is missed without a warning, and a second delivery causes false
shortages.

## Options
1. **Match each invoice on its own against the order.** Small change, but no single invoice shows
   that two of them together bill too much.
2. **Keep one-to-one rows, with several rows per ordered item.** No database change, but rows would
   pair a certain delivery with a certain invoice, a link that doesn't exist on paper.
3. **One row per ordered item, with lists of delivery and invoice lines.** Honest and easy to
   explain, but it changes the database, API, website, and connector.

For the dollar amount of extra units when prices differ: average price, most expensive first, or
last billed first.

## Decision
Option 3. Units are counted in invoice date order (then document id and line number), and the
last billed are the extra ones. This matches how a clerk works: earlier invoices were already
accepted, and the latest one is questioned. An average would produce a price that appears on no
invoice.

## Consequences
- ➕ Split invoices, split deliveries, and repeated lines all follow one rule.
- ➕ With one delivery and one invoice, the results are the same as before.
- ➖ The API's line fields become lists, so the website and connector change in the same release.
- ➖ When a new document changes an item's facts, its problem opens again and needs a new decision.
