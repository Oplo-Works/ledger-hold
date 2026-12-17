#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
ROOT="$PWD"
CAST_DIR="$ROOT/recordings"
SEG_DIR="$CAST_DIR/mp4-segments"
OUT="$ROOT/demo-silent.mp4"
WIDTH=1920
HEIGHT=1080
FPS=25
BG="0x121314"

for tool in agg ffmpeg ffprobe node; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "missing required tool: $tool" >&2
    exit 1
  fi
done

if [[ ! -f "$CAST_DIR/manifest.json" ]]; then
  echo "recordings/manifest.json not found — run scripts/record-demo.sh first" >&2
  exit 1
fi

rm -rf "$SEG_DIR"
mkdir -p "$SEG_DIR"
rm -f "$OUT"

echo "== Ledger Hold: casts -> mp4 -> demo-silent.mp4 =="

mapfile -t ROWS < <(node --input-type=module -e "
import fs from 'node:fs';
const m = JSON.parse(fs.readFileSync('recordings/manifest.json', 'utf8'));
for (const s of m.segments) console.log([s.file, s.voiceSeconds].join('\t'));
")

CONCAT_LIST="$SEG_DIR/concat.txt"
: > "$CONCAT_LIST"

i=0
for row in "${ROWS[@]}"; do
  IFS=$'\t' read -r file dur <<< "$row"
  i=$((i + 1))
  base="${file%.cast}"
  gif="$SEG_DIR/$base.gif"
  seg="$SEG_DIR/$base.mp4"

  agg "$CAST_DIR/$file" "$gif" --cols 150 --rows 38 --font-size 20 --theme asciinema \
    --idle-time-limit 60 --fps-cap 30 -q

  ffmpeg -y -loglevel error -i "$gif" \
    -vf "fps=$FPS,scale=$WIDTH:$HEIGHT:force_original_aspect_ratio=decrease:flags=lanczos,pad=$WIDTH:$HEIGHT:(ow-iw)/2:(oh-ih)/2:color=$BG,tpad=stop_mode=clone:stop_duration=5" \
    -t "$dur" -c:v libx264 -preset veryfast -crf 28 -pix_fmt yuv420p -movflags +faststart -an "$seg"

  actual=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$seg")
  printf '%s\t%.3f\t%.3f\n' "$base" "$dur" "$actual"
  echo "file '$seg'" >> "$CONCAT_LIST"
done > "$SEG_DIR/segments.tsv"
column -t -s $'\t' "$SEG_DIR/segments.tsv" | sed 's/^/  segment  /'

ffmpeg -y -loglevel error -f concat -safe 0 -i "$CONCAT_LIST" -c copy -movflags +faststart "$OUT"

echo ""
echo "== verification =="
node scripts/verify-commit.mjs 32 || true
echo ""

fail=0
check_cast() {
  local file="$1" needle="$2" label="$3"
  if grep -qF "$needle" "$CAST_DIR/$file"; then
    echo "  OK   $label"
  else
    echo "  FAIL $label (missing '$needle' in $file)"
    fail=1
  fi
}
check_cast 03-agent-inspect.cast "CONFIRMED 31 | HOLD 8 | REJECTED 1" "pre-answer counter 31/8/1"
check_cast 03-agent-inspect.cast "flagged:       \$5,402" "pre-answer flagged \$5,402"
check_cast 04-report-answer-loop.cast "CONFIRMED 32 | HOLD 7 | REJECTED 1" "post-answer counter 32/7/1"
check_cast 04-report-answer-loop.cast "flagged:       \$5,072" "post-answer flagged \$5,072"
check_cast 05-human-commit.cast "COMMITTED: 32 CONFIRMED rows" "commit writes 32 CONFIRMED rows"
check_cast 05-human-commit.cast "ALREADY_COMMITTED" "second commit refused"

COMMITTED_ROWS=$(node --input-type=module -e "
import fs from 'node:fs';
import { parseCsv } from './src/csv.js';
console.log(parseCsv(fs.readFileSync('committed/ledger.csv','utf8')).rows.length);
")
if [[ "$COMMITTED_ROWS" == "32" ]]; then
  echo "  OK   committed/ledger.csv has 32 data rows"
else
  echo "  FAIL committed/ledger.csv has $COMMITTED_ROWS data rows (expected 32)"
  fail=1
fi

DUR=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$OUT")
RES=$(ffprobe -v error -select_streams v:0 -show_entries stream=width,height,r_frame_rate -of csv=p=0 "$OUT")
if node -e "process.exit(Math.abs(Number(process.argv[1]) - 142) < 0.05 ? 0 : 1)" "$DUR"; then
  echo "  OK   demo-silent.mp4 duration ${DUR}s (target 142s)"
else
  echo "  FAIL demo-silent.mp4 duration ${DUR}s (target 142s)"
  fail=1
fi
if [[ "$RES" == "1920,1080,25/1" ]]; then
  echo "  OK   demo-silent.mp4 is 1920x1080 @ 25fps"
else
  echo "  FAIL demo-silent.mp4 stream is $RES (expected 1920,1080,25/1)"
  fail=1
fi

SIZE_BYTES=$(stat -c %s "$OUT")
SIZE_MB=$(node -e "console.log((Number(process.argv[1])/1048576).toFixed(2))" "$SIZE_BYTES")
{
  echo "Ledger Hold — video verification"
  echo ""
  echo "output:     demo-silent.mp4"
  echo "resolution: 1920x1080 @ ${FPS}fps"
  echo "duration:   ${DUR}s (target 142s)"
  echo "size:       ${SIZE_MB} MB (${SIZE_BYTES} bytes)"
  echo "counters:   31/8/1 (\$5,402) -> 32/7/1 (\$5,072)"
  echo "commit:     ${COMMITTED_ROWS} CONFIRMED rows, second commit refused"
  echo "status:     $([[ $fail -eq 0 ]] && echo PASS || echo FAIL)"
} > "$CAST_DIR/video-verification.txt"

echo ""
echo "== file sizes =="
du -h "$OUT" "$SEG_DIR"/*.mp4 | sort -h
echo ""
if [[ $fail -ne 0 ]]; then
  echo "VERIFICATION FAILED" >&2
  exit 1
fi
echo "VERIFIED: demo-silent.mp4 (${SIZE_MB} MB, ${DUR}s, 1920x1080)"
