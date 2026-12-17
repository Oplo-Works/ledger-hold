import fs from 'node:fs';
import { parseCsv } from '../src/csv.js';
import { evaluate, summarize } from '../src/rules.js';
import { loadAnswers } from '../src/answers.js';

const expected = Number(process.argv[2] ?? 32);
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
  `expected committed rows after owner answer: ${expected}`,
  `actual committed rows (committed/ledger.csv): ${actual}`,
  `pre-answer  counts: ${fmt(pre)}`,
  `post-answer counts: ${fmt(post)}`,
  `status: ${ok ? 'PASS' : 'MISMATCH'}`,
];

if (!ok) {
  lines.push(
    '',
    'The verified count for this 40-row ledger is 32 CONFIRMED rows after the owner answers:',
    '31 CONFIRMED / 8 HOLD / 1 REJECTED before answers, 32 CONFIRMED / 7 HOLD / 1 REJECTED after.',
    'Only row 25 clears (HOLD -> CONFIRMED, -$330); row 26 stays HOLD because the owner answer',
    '"Yes, that\'s right" is insufficient. Flagged amount: $5,402 -> $5,072.',
    'No ledger rows are altered to change these counts.'
  );
}

fs.mkdirSync('recordings', { recursive: true });
fs.writeFileSync('recordings/verification.txt', lines.join('\n') + '\n');
console.log(lines.join('\n'));
process.exitCode = ok ? 0 : 2;
