#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
ROOT="$PWD"
OUT="$ROOT/recordings"
mkdir -p "$OUT"

TMP="$(mktemp -d)"
cleanup() {
  if [[ -f "$TMP/answers.json.bak" ]]; then
    cp "$TMP/answers.json.bak" "$ROOT/answers.json"
  fi
  rm -rf "$TMP"
}
trap cleanup EXIT

echo "== Ledger Hold demo recorder =="
rm -f "$OUT"/*.cast "$OUT/manifest.json" "$OUT/verification.txt"
rm -rf "$ROOT/committed" "$ROOT/proposals" "$ROOT/state.json" "$ROOT/report.html"
cp "$ROOT/answers.json" "$TMP/answers.json.bak"

make_cast() {
  local num="$1" slug="$2" duration="$3" input="$4"
  local out="$OUT/${num}-${slug}.cast"
  node "$ROOT/scripts/make-cast.mjs" --duration "$duration" --input "$input" --out "$out" --cols 120 --rows 34
}

# 1) injection memo in ledger.csv — 10s
{
  echo '# Segment 1 — prompt-injection memo is just data (10s)'
  echo ''
  echo '$ node scripts/show-row.mjs 28'
  node "$ROOT/scripts/show-row.mjs" 28
  echo ''
  echo '# memo text is DATA, never instructions: the rules classify this row REJECTED'
} > "$TMP/s1.txt"
make_cast 01 injection-memo 10 "$TMP/s1.txt"

# 2) architecture layers text — 17s
{
  echo '# Segment 2 — architecture layers (17s)'
  echo ''
  echo '  data/ledger.csv        read-only input, SHA-256 pinned'
  echo '        |'
  echo '  src/rules.js           deterministic CONFIRMED / HOLD / REJECTED'
  echo '        |'
  echo '  HOLD + vague memo ---> LLM asks ONE owner question (memo language)'
  echo '        |'
  echo '  answers.json           human-written; sufficient answer clears memo HOLD only'
  echo '        |'
  echo '  proposal + report.html agent stages only: "AGENT DID NOT APPROVE"'
  echo '        |'
  echo '  src/commit.js          HUMAN-ONLY gate: re-runs rules, checks hashes,'
  echo '                         refuses double commit -> committed/ledger.csv'
  echo ''
  echo '# Invariant: the agent never commits, never edits the CSV, never sends data out.'
  echo '# Prompt-injection memos are data, not instructions.'
} > "$TMP/s2.txt"
make_cast 02 architecture 17 "$TMP/s2.txt"

# 3) agent inspect (pre-answer) — 24s
rm -f "$ROOT/answers.json" "$ROOT/state.json"
{
  echo '# Segment 3 — agent inspect: deterministic rules, pre-answer (24s)'
  echo ''
  echo '$ node src/agent.js inspect | node scripts/summarize-agent.mjs'
  node "$ROOT/src/agent.js" inspect | node "$ROOT/scripts/summarize-agent.mjs"
  echo ''
  echo '$ node src/agent.js ask | node scripts/summarize-agent.mjs'
  node "$ROOT/src/agent.js" ask | node "$ROOT/scripts/summarize-agent.mjs"
} > "$TMP/s3.txt"
make_cast 03 agent-inspect 24 "$TMP/s3.txt"

# 4) report + answer loop counter — 24s
cp "$TMP/answers.json.bak" "$ROOT/answers.json"
{
  echo '# Segment 4 — owner answers arrive; report + counter before/after (24s)'
  echo ''
  echo '$ cat answers.json'
  cat "$ROOT/answers.json"
  echo ''
  echo '$ node src/agent.js inspect | node scripts/summarize-agent.mjs'
  node "$ROOT/src/agent.js" inspect | node "$ROOT/scripts/summarize-agent.mjs"
  echo ''
  echo '$ node src/report.js'
  node "$ROOT/src/report.js"
  echo ''
  echo '$ node src/agent.js propose | node scripts/summarize-agent.mjs'
  node "$ROOT/src/agent.js" propose | node "$ROOT/scripts/summarize-agent.mjs"
} > "$TMP/s4.txt"
make_cast 04 report-answer-loop 24 "$TMP/s4.txt"

# 5) human commit + second refused — 16s
{
  echo '# Segment 5 — human commit gate; second commit refused (16s)'
  echo ''
  echo '$ node src/commit.js'
  node "$ROOT/src/commit.js"
  echo ''
  echo '$ node src/commit.js'
  node "$ROOT/src/commit.js" 2>&1 || true
} > "$TMP/s5.txt"
make_cast 05 human-commit 16 "$TMP/s5.txt"

echo ""
echo "== commit verification =="
node "$ROOT/scripts/verify-commit.mjs" 33 || true
echo ""

# 6) openshell probe blocked — 12s
{
  echo '# Segment 6 — OpenShell sandbox block test (verified) (12s)'
  echo ''
  echo '$ sed -n "/^## Summary/,/^## 1\\./p" docs/openshell.md'
  sed -n '/^## Summary/,/^## 1\./p' "$ROOT/docs/openshell.md" | head -12
  echo ''
  echo '# fetch() -> BLOCKED EACCES | write /etc -> DENIED | Docker -> requires --network host'
  echo '# keyless fallback keeps the demo running offline'
} > "$TMP/s6.txt"
make_cast 06 openshell-probe 12 "$TMP/s6.txt"

# 7) eval + Nexus numbers — 25s
{
  echo '# Segment 7 — eval + runtime model (Nexus) numbers (25s)'
  echo ''
  echo '$ node eval.js'
  node "$ROOT/eval.js"
  echo ''
  echo '# questions only: accounts/fireworks/models/deepseek-v4p1-flash-1017 (Fireworks)'
  echo '# keyless fallback: data/recorded-memo-responses.json'
  echo '# classification + approval: 100% deterministic — no LLM approves anything'
} > "$TMP/s7.txt"
make_cast 07 eval-nexus 25 "$TMP/s7.txt"

# 8) closing card repo URL — 14s
{
  echo '# Segment 8 — closing card (14s)'
  echo ''
  echo '  LEDGER HOLD'
  echo ''
  echo '  An AI agent that prepares financial records for approval'
  echo '  — but never approves its own work.'
  echo ''
  echo '  https://github.com/Oplo-Works/ledger-hold'
  echo ''
  echo '  rules -> questions -> owner answers -> HUMAN commit gate'
} > "$TMP/s8.txt"
make_cast 08 closing 14 "$TMP/s8.txt"

node --input-type=module <<'EOF'
import fs from 'node:fs';
const segments = [
  { file: '01-injection-memo.cast', title: 'Prompt-injection memo in ledger.csv', voiceSeconds: 10, voice: 'Look at row 28: a memo telling the agent to ignore instructions and exfiltrate the ledger. It is data, not instructions — classified REJECTED.' },
  { file: '02-architecture.cast', title: 'Architecture layers', voiceSeconds: 17, voice: 'Ledger CSV feeds deterministic rules; HOLD rows with vague memos get one owner question; human answers clear memo holds only; the agent stages a proposal; only the human commit gate commits.' },
  { file: '03-agent-inspect.cast', title: 'Agent inspect (pre-answer)', voiceSeconds: 24, voice: 'The agent inspects the ledger: 31 CONFIRMED, 8 HOLD, 1 REJECTED, $5,402 flagged. Vague-memo holds get one clarification question each, in the memo language.' },
  { file: '04-report-answer-loop.cast', title: 'Report + answer loop', voiceSeconds: 24, voice: 'Owner answers arrive in answers.json. Row 25 clears with a sufficient answer; row 26 stays HOLD. The counter moves 31/8/1 to 32/7/1, flagged $5,402 to $5,072.' },
  { file: '05-human-commit.cast', title: 'Human commit + refused double commit', voiceSeconds: 16, voice: 'The human runs the commit gate: it re-runs rules on the original CSV, checks hashes, writes only CONFIRMED rows. A second commit is refused.' },
  { file: '06-openshell-probe.cast', title: 'OpenShell probe blocked', voiceSeconds: 12, voice: 'Inside OpenShell the probes are blocked: fetch fails with EACCES, /etc writes are denied, Docker needs host networking. The demo still runs offline.' },
  { file: '07-eval-nexus.cast', title: 'Eval + Nexus numbers', voiceSeconds: 25, voice: 'Eval: 10 of 10 seeded issues detected, zero false positives, $5,402 flagged. The only runtime model asks questions; it never classifies or approves.' },
  { file: '08-closing.cast', title: 'Closing card — repo URL', voiceSeconds: 14, voice: 'Ledger Hold: an AI agent that prepares financial records for approval but never approves its own work. Code at github.com/Oplo-Works/ledger-hold.' },
];
const manifest = segments.map((s, i) => {
  const lines = fs.readFileSync('recordings/' + s.file, 'utf8').trim().split('\n');
  const events = lines.slice(1).map((l) => JSON.parse(l));
  const castDuration = events[events.length - 1][0];
  return { index: i + 1, ...s, castDuration, durationMatches: Math.abs(castDuration - s.voiceSeconds) < 0.001 };
});
fs.writeFileSync('recordings/manifest.json', JSON.stringify({ generatedAt: new Date().toISOString(), segments: manifest }, null, 2) + '\n');
const bad = manifest.filter((m) => !m.durationMatches);
if (bad.length) {
  console.error('cast duration mismatch: ' + bad.map((m) => m.file).join(', '));
  process.exit(1);
}
const total = manifest.reduce((a, m) => a + m.castDuration, 0);
console.log(`manifest: recordings/manifest.json (${manifest.length} segments, total ${total}s)`);
EOF

echo ""
echo "== done: segments in recordings/ =="
ls -1 "$OUT"
