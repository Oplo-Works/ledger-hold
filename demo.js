import fs from 'node:fs';
import { parseCsv } from './src/csv.js';
import { evaluate, summarize } from './src/rules.js';
import { loadAnswers } from './src/answers.js';
import { generateOwnerQuestions } from './src/memo.js';
import { buildProposal, writeProposal } from './src/propose.js';
import { commitLedger } from './src/commit.js';
import { writeReport } from './src/report.js';

const dataPath = process.argv[2] ?? 'data/ledger.csv';
const answersPath = process.argv[3] ?? 'answers.json';
const proposalPath = 'proposals/ledger.proposal.json';
const committedDir = 'committed';
const reportPath = 'report.html';

const stage = (n, title) => console.log(`\n=== [${n}/4] ${title} ===`);

console.log('Ledger Hold demo: propose -> report -> answers -> commit');
console.log(`  ledger:  ${dataPath}`);
console.log(`  answers: ${answersPath} (human-written; the agent never writes it)`);

if (fs.existsSync(committedDir)) {
  console.log('\n[demo] resetting committed/ for a clean end-to-end run');
  fs.rmSync(committedDir, { recursive: true, force: true });
}

const { rows } = parseCsv(fs.readFileSync(dataPath, 'utf8'));
const before = evaluate(rows);

stage(1, 'PROPOSE — agent proposes, never approves');
const proposal = buildProposal({ dataPath });
const { hash: proposalHash } = writeProposal(proposal, proposalPath);
const beforeSum = summarize(before);
console.log(
  `  proposal written (${proposal.proposedConfirmedIndexes.length}/${beforeSum.total} rows proposed CONFIRMED; HOLD ${beforeSum.counts.HOLD}, REJECTED ${beforeSum.counts.REJECTED})`
);
console.log(`  proposal sha256: ${proposalHash}`);
console.log('  the proposal is a suggestion only — the commit gate re-derives everything itself');

stage(2, 'REPORT — owner questions + review draft');
const questions = await generateOwnerQuestions({ results: before });
if (questions.size === 0) {
  console.log('  no unstructured memos; no questions needed');
}
for (const [idx, q] of questions) {
  console.log(`  row ${idx} [question via ${q.source}] ${q.question ?? q.reason}`);
  if (q.apiError) console.log(`    api note: ${q.apiError} (fell back to recorded responses)`);
}
writeReport(before, reportPath, {
  sourcePath: dataPath,
  sourceHash: proposal.sourceHash,
  proposalHash,
  questions,
  before,
  answers: new Map(),
});
console.log(`  ${reportPath} written (review draft: questions shown, answers pending)`);

stage(3, 'ANSWERS — human answers.json is read, not written, by the agent');
const answers = loadAnswers(answersPath);
console.log(`  loaded ${answers.count} owner answer(s) from ${answersPath} (sha256 ${answers.hash?.slice(0, 12)}…)`);
const after = evaluate(rows, { answers: answers.map });
const afterSum = summarize(after);
for (const r of after) {
  const b = before.find((x) => x.index === r.index);
  if (b.status !== r.status) {
    console.log(`  row ${r.index}: ${b.status} -> ${r.status} — ${r.reason}`);
  } else if (answers.map.has(r.index)) {
    console.log(`  row ${r.index}: stays ${r.status} — ${r.reason}`);
  }
}
console.log(
  `  after answers: CONFIRMED ${afterSum.counts.CONFIRMED} / HOLD ${afterSum.counts.HOLD} / REJECTED ${afterSum.counts.REJECTED}`
);
writeReport(after, reportPath, {
  sourcePath: dataPath,
  sourceHash: proposal.sourceHash,
  proposalHash,
  questions,
  before,
  answers: answers.map,
  answersHash: answers.hash,
});
console.log(`  ${reportPath} refreshed with before/after per row`);

stage(4, 'COMMIT — human gate re-rules everything from the original CSV');
const commit = commitLedger({ dataPath, proposalPath, committedDir, answersPath });
const extra =
  commit.rowCount > proposal.proposedConfirmedIndexes.length
    ? ` (${commit.rowCount - proposal.proposedConfirmedIndexes.length} row(s) beyond the pre-answer proposal, cleared only by owner answers + rules)`
    : '';
if (commit.ok) {
  console.log(`  COMMITTED: ${commit.rowCount} CONFIRMED rows -> ${commit.committedPath}${extra}`);
  console.log(`  manifest:  ${commit.manifestPath}`);
} else {
  console.error(`  REFUSED (${commit.code}): ${commit.message}`);
}

writeReport(after, reportPath, {
  sourcePath: dataPath,
  sourceHash: proposal.sourceHash,
  proposalHash,
  questions,
  before,
  answers: answers.map,
  answersHash: answers.hash,
  committed: commit.ok
    ? { ok: true, rowCount: commit.rowCount, committedAt: new Date().toISOString() }
    : commit,
});
console.log(`  ${reportPath} finalized with the approval outcome`);

console.log('\n=== demo summary ===');
console.log(
  `  rows: ${afterSum.total} | proposed CONFIRMED: ${proposal.proposedConfirmedIndexes.length} | committed: ${commit.ok ? commit.rowCount : 'REFUSED'}`
);
console.log(`  flagged amount still on hold: ${afterSum.flaggedAmount.toLocaleString('en-US')}`);
console.log('  invariant held: the agent only asked questions and proposed; deterministic rules');
console.log('  plus human answers did the clearing, and a human gate did the committing.');
if (!commit.ok) process.exitCode = 1;
