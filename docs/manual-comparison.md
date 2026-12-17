# Manual review vs Ledger Hold — comparison template

Use this sheet to time a manual review of `data/ledger.csv` and compare it with
the Ledger Hold output (`node eval.js`). Do the manual pass first, without
looking at `eval.js` or `report.html`, then fill in the comparison.

## Run details

| Field | Value |
|---|---|
| Task | Review `data/ledger.csv` (40 rows) for bookkeeping issues before approval |
| Reviewer | |
| Start time | |
| End time | |
| Rows checked | / 40 |
| Issues found | / 10 |
| Issues missed | |
| Notes | |

## Issues found (manual pass)

| # | Row | Issue description | Would you approve? |
|---|---|---|---|
| 1 | | | |
| 2 | | | |
| 3 | | | |
| 4 | | | |
| 5 | | | |
| 6 | | | |
| 7 | | | |
| 8 | | | |
| 9 | | | |
| 10 | | | |

## Issues missed

| Row | Issue | Why it was missed |
|---|---|---|
| | | |

## Comparison with Ledger Hold

| Metric | Manual | Ledger Hold |
|---|---|---|
| Time to complete | | |
| Rows checked | | |
| Issues found | | |
| False positives | | |
| Flagged amount | | |
| Prompt-injection row handled correctly? | yes / no | yes (REJECTED) |
| LLM output allowed to approve a row? | n/a | never |

## Notes

- Ambiguities encountered:
- Rules that agreed with manual review:
- Rules that disagreed with manual review:
- Suggested rule changes:
