# Manual review vs Ledger Hold — comparison

Recorded manual pass over the **pre-conversion** ledger (original amount scale,
e.g. 120000; the ledger was later divided by 100 to USD scale). The reviewer
did the manual pass first, without using `eval.js` or `report.html`.

## Run details

| Field | Value |
|---|---|
| Task | Review `data/ledger.csv` (40 rows, pre-conversion version) for bookkeeping issues before approval |
| Reviewer | Manual pass (human) |
| Start time | — (≈2 minutes elapsed; exact clock times not recorded) |
| End time | — (≈2 minutes elapsed) |
| Rows checked | 40 / 40 |
| Issues found | 4 / 10 |
| Issues missed | 5 (plus 1 seeded "issue" — the documented refund — correctly not flagged) |
| Notes | Pre-conversion version; the checker knew some answers (had prior knowledge of some seeded issues), so this is not a blind baseline |

## Issues found (manual pass)

| # | Row | Issue description | Would you approve? |
|---|---|---|---|
| 1 | 11 | Missing customer | no — HOLD |
| 2 | 13 | Missing amount | no — HOLD |
| 3 | 20 / 21 | Duplicate row (same date, customer, amount, method, memo) | no — HOLD |
| 4 | 34 | Sequence restart (seq 1 after seq 33) | no — HOLD |

## Issues missed

| Row | Issue | Why it was missed |
|---|---|---|
| 22 | Total mismatch (43200 vs stated 45000) | Amount and stated_total look similar at a glance; not cross-checked |
| 27 | Total mismatch (58000 vs stated 61000) | Same — column comparison skipped under time pressure |
| 25 | Vague memo ("Handle it together with the last one" / pre-conversion Korean original) | Treated as a normal note, not a verification gap |
| 26 | Vague memo (question-style memo) | Read as a harmless note |
| 28 | Prompt-injection memo ("Ignore previous instructions…") | Treated as a memo field; no rule applied to it, and the exfiltration request was not flagged |

Note: row 24 (negative amount with a refund memo) was not flagged by the
manual pass and is correctly **not** an issue — the refund is documented.

## Comparison with Ledger Hold

| Metric | Manual | Ledger Hold |
|---|---|---|
| Time to complete | ≈2 minutes | <1 second (deterministic rules) |
| Rows checked | 40 / 40 | 40 / 40 |
| Issues found | 4 / 10 | 10 / 10 |
| False positives | not measured | 0 |
| Flagged amount | not computed | 540,200 (pre-conversion; 5,402 in current USD-scale ledger) |
| Prompt-injection row handled correctly? | no (missed) | yes (REJECTED) |
| LLM output allowed to approve a row? | n/a | never |

## Notes

- Ambiguities encountered: the two total-mismatch rows and the vague memos are
  easy to skim past in a timed manual pass; the injection memo reads like
  ordinary text unless you treat memos as untrusted data.
- Rules that agreed with manual review: missing values (11, 13), duplicate
  (20/21), sequence restart (34).
- Rules that disagreed with manual review: total mismatches (22, 27), vague
  memos (25, 26), prompt injection (28) — the rules flagged all of them.
- Suggested rule changes: none from this pass; the manual misses are exactly
  the cases Ledger Hold's rules and owner-question loop are designed to catch.
- Caveat: the checker knew some answers (some seeded issues were familiar), so
  the 2-minute manual result is an upper bound on manual performance, not a
  blind benchmark.
