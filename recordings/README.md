# Demo recordings

Terminal segments recorded by `scripts/record-demo.sh` (asciinema v2 `.cast`
files, timed to the voiceover durations):

| # | File | Duration | Segment |
|---|---|---|---|
| 1 | `01-injection-memo.cast` | 10s | Injection memo in `data/ledger.csv` (row 28) |
| 2 | `02-architecture.cast` | 17s | Architecture layers text |
| 3 | `03-agent-inspect.cast` | 24s | `agent inspect` (pre-answer) + `ask` |
| 4 | `04-report-answer-loop.cast` | 24s | Owner answers + report + before/after counter |
| 5 | `05-human-commit.cast` | 16s | Human commit gate + refused double commit |
| 6 | `06-openshell-probe.cast` | 12s | OpenShell block test summary |
| 7 | `07-eval-nexus.cast` | 25s | `eval.js` + runtime model note |
| 8 | `08-closing.cast` | 14s | Closing card — repo URL |

Total: 142s (2:22).

- `manifest.json` — per-segment title, voice line, target and actual cast duration.
- `verification.txt` — commit-row verification after the owner answer.

Play with `asciinema play recordings/<file>.cast` (or the asciinema web player);
convert to GIF/video with `agg recordings/<file>.cast out.gif`.

Regenerate everything with:

```bash
bash scripts/record-demo.sh
```

The script records real command output (it never fabricates rule results). It
temporarily hides `answers.json` for the pre-answer inspect segment and restores
it afterwards; the original CSV is never modified.
