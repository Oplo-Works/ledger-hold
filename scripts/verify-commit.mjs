import fs from 'node:fs';
import { parseCsv } from '../src/csv.js';
import { evaluate, summarize } from '../src/rules.js';
import { loadAnswers } from '../src/answers.js';

const expected = Number(process.argv[2] ?? 33);
const { rows } = parseCsv(fs.readFileSync('data/ledger.csv', 'utf8'));
const pre = summarize(evaluate(rows));
const post = summarize(evaluate(rows, { answers: loadAnswers('answers.json').map }));
const committedPath = 'committed/ledger.csv';
const actual = fs.existsSync(committedPath)
  ? parseCsv(fs.readFileSync(committedPath, 'utf8')).rows.length
  : null;
const ok = actual === expected;
const fmt = (s) =>
  `${s.counts.CONFIRMED} CONFIRMED / ${s.counts.HOLD} HOLD / ${s.counts.REJECTED} REJECTED, flagged $${s.flaggedAmount.toLocaleString('en-US')}`;

const lines = [
  'Ledger Hold — commit verification',
  '',
  `expected committed rows after owner answer (brief): ${expected}`,
  `actual committed rows (committed/ledger.csv):      ${actual}`,
  `pre-answer  counts: ${fmt(pre)}`,
  `post-answer counts: ${fmt(post)}`,
  `status: ${ok ? 'PASS' : 'MISMATCH'}`,
];

if (!ok) {
  lines.push(
    '',
    'The brief expected 33 committed rows (and pre-answer 32/7/1). The current 40-row ledger',
    'has 31 CONFIRMED / 8 HOLD / 1 REJECTED before answers and 32 CONFIRMED / 7 HOLD / 1 REJECTED',
    'after the owner answers: only row 25 is cleared (HOLD -> CONFIRMED, -$330), while row 26',
    'stays HOLD because the owner answer "Yes, that\'s right" is insufficient.',
    'The flagged amounts match the brief exactly: $5,402 -> $5,072.',
    'The recording uses the real rule output; no ledger rows were altered to force 33.'
  );
}

fs.mkdirSync('recordings', { recursive: true });
fs.writeFileSync('recordings/verification.txt', lines.join('\n') + '\n');
console.log(lines.join('\n'));
process.exitCode = ok ? 0 : 2;
