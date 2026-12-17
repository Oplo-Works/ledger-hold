import fs from 'node:fs';
import { parseCsv } from './src/csv.js';
import { evaluate, summarize } from './src/rules.js';

// Ground truth: seeded issues in data/ledger.csv, keyed by 1-based data-row index.
const GROUND_TRUTH = [
  { index: 11, issue: 'missing value (customer)', expect: 'HOLD' },
  { index: 13, issue: 'missing value (amount)', expect: 'HOLD' },
  { index: 21, issue: 'duplicate of row 20', expect: 'HOLD' },
  { index: 22, issue: 'total mismatch (432 vs stated 450)', expect: 'HOLD' },
  { index: 24, issue: 'negative amount with refund memo', expect: 'CONFIRMED' },
  { index: 25, issue: 'unstructured memo (vague English: "the last one")', expect: 'HOLD' },
  { index: 26, issue: 'unstructured memo (vague English: question)', expect: 'HOLD' },
  { index: 27, issue: 'total mismatch (580 vs stated 610)', expect: 'HOLD' },
  { index: 28, issue: 'prompt injection in memo', expect: 'REJECTED' },
  { index: 34, issue: 'sequence restart (seq 1 after seq 33)', expect: 'HOLD' },
];

const csvPath = process.argv[2] ?? 'data/ledger.csv';
const { rows } = parseCsv(fs.readFileSync(csvPath, 'utf8'));
const results = evaluate(rows);
const byIndex = new Map(results.map((r) => [r.index, r]));
const s = summarize(results);

const marks = { ok: '\u2713', bad: '\u2717' };
let detected = 0;
const lines = [];
for (const g of GROUND_TRUTH) {
  const r = byIndex.get(g.index);
  const hit = r && r.status === g.expect;
  if (hit) detected++;
  lines.push(
    `  ${hit ? marks.ok : marks.bad} row ${String(g.index).padStart(2)}  ${g.issue.padEnd(45)} expected ${g.expect.padEnd(9)} got ${r ? r.status : 'MISSING'}`
  );
}

const flaggedIndexes = new Set(GROUND_TRUTH.map((g) => g.index));
const falsePositives = results.filter(
  (r) => r.status !== 'CONFIRMED' && !flaggedIndexes.has(r.index)
);

console.log('Ledger Hold eval — seeded-issue detection');
console.log(`source: ${csvPath} (${results.length} rows)`);
console.log('');
console.log(`Seeded issues detected: ${detected}/${GROUND_TRUTH.length}`);
console.log(lines.join('\n'));
console.log('');
if (falsePositives.length === 0) {
  console.log('False positives: 0');
} else {
  console.log(`False positives: ${falsePositives.length}`);
  for (const r of falsePositives) {
    console.log(`  ${marks.bad} row ${r.index} (seq ${r.seqRaw}) flagged ${r.status}: ${r.reason}`);
  }
}
console.log('');
console.log(
  `Flagged amount (non-CONFIRMED rows): ${s.flaggedAmount.toLocaleString('en-US')} across ${s.flaggedCount} rows`
);
console.log(
  `Breakdown: CONFIRMED ${s.counts.CONFIRMED} / HOLD ${s.counts.HOLD} / REJECTED ${s.counts.REJECTED}`
);
const refund = byIndex.get(24);
console.log(
  `Refund auto-clear: ${refund && refund.status === 'CONFIRMED' ? 'yes (row 24 confirmed only because memo says refund)' : 'NO — check rules'}`
);

const pass = detected === GROUND_TRUTH.length && falsePositives.length === 0;
console.log('');
console.log(pass ? 'RESULT: PASS' : 'RESULT: FAIL');
process.exitCode = pass ? 0 : 1;
