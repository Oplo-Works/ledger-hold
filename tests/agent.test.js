import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runInspect, runAsk, runPropose } from '../src/agent.js';

const HEADER = 'seq,date,customer,amount,method,memo,stated_total\n';
const CSV =
  HEADER +
  '1,2026-12-01,Acme Ltd,100000,bank,Design retainer December,100000\n' +
  '2,2026-12-01,Mirae Gym,33000,cash,지난번 거랑 같이 처리,33000\n' +
  '3,2026-12-02,Beta Corp,43200,card,Workshop handouts,45000\n';

const SUFFICIENT =
  'Poster printing for the December re-opening event. Invoice IN-1207, dated 2026-11-28, 33,000 KRW paid in cash.';

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-hold-agent-'));
  const ctx = {
    dir,
    csvPath: path.join(dir, 'ledger.csv'),
    answersPath: path.join(dir, 'answers.json'),
    statePath: path.join(dir, 'state.json'),
    proposalPath: path.join(dir, 'proposals', 'proposal.json'),
    reportPath: path.join(dir, 'report.html'),
    fallbackPath: path.join(dir, 'recorded.json'),
  };
  fs.writeFileSync(ctx.csvPath, CSV);
  fs.writeFileSync(
    ctx.fallbackPath,
    JSON.stringify({
      2: {
        question: '지난번 거래가 어느 건인가요? 청구 번호와 거래일을 알려주세요.',
        reason: '참조가 불명확합니다.',
      },
    })
  );
  return ctx;
}

const opts = (ctx) => ({
  csvPath: ctx.csvPath,
  answersPath: ctx.answersPath,
  statePath: ctx.statePath,
  proposalPath: ctx.proposalPath,
  reportPath: ctx.reportPath,
  fallbackPath: ctx.fallbackPath,
});

test('inspect twice resumes the same batch instead of restarting', () => {
  const ctx = setup();
  const first = runInspect(opts(ctx));
  assert.equal(first.resumed, false);
  assert.equal(first.counts.HOLD, 2);
  assert.equal(first.counts.CONFIRMED, 1);

  const second = runInspect(opts(ctx));
  assert.equal(second.resumed, true);
  assert.equal(second.batchId, first.batchId);
  assert.deepEqual(second.rows, first.rows);

  const state = JSON.parse(fs.readFileSync(ctx.statePath, 'utf8'));
  assert.equal(state.batchId, first.batchId);
  assert.equal(state.statuses.length, 3);
});

test('ask reuses stored questions on the second run (no regeneration)', async () => {
  const ctx = setup();
  const first = await runAsk(opts(ctx));
  assert.equal(first.regenerated, 1);
  assert.equal(first.questions.length, 1);
  assert.equal(first.questions[0].index, 2);
  assert.equal(first.questions[0].source, 'recorded');
  const generatedAt = first.questions[0].generatedAt;

  const second = await runAsk(opts(ctx));
  assert.equal(second.resumed, true);
  assert.equal(second.regenerated, 0);
  assert.equal(second.batchId, first.batchId);
  assert.equal(second.questions[0].generatedAt, generatedAt);
  assert.equal(second.questions[0].question, first.questions[0].question);

  const state = JSON.parse(fs.readFileSync(ctx.statePath, 'utf8'));
  assert.equal(Object.keys(state.questions).length, 1);
});

test('owner answers update statuses within the same batch (resume, not restart)', () => {
  const ctx = setup();
  const before = runInspect(opts(ctx));
  const holdRow = before.rows.find((r) => r.index === 2);
  assert.equal(holdRow.status, 'HOLD');

  fs.writeFileSync(ctx.answersPath, JSON.stringify([{ row: 2, answer: SUFFICIENT }]));

  const after = runInspect(opts(ctx));
  assert.equal(after.resumed, true);
  assert.equal(after.batchId, before.batchId);
  const cleared = after.rows.find((r) => r.index === 2);
  assert.equal(cleared.status, 'CONFIRMED');
  assert.match(cleared.reason, /owner answer/);

  const state = JSON.parse(fs.readFileSync(ctx.statePath, 'utf8'));
  assert.ok(state.answersSeen['2']);
  assert.equal(state.answersHash.length, 64);
});

test('changing the source ledger starts a new batch', async () => {
  const ctx = setup();
  const first = await runAsk(opts(ctx));
  assert.equal(first.regenerated, 1);

  fs.writeFileSync(
    ctx.csvPath,
    CSV + '4,2026-12-03,Gamma Inc,20000,cash,Late addition,20000\n'
  );

  const second = await runAsk(opts(ctx));
  assert.equal(second.resumed, false);
  assert.notEqual(second.batchId, first.batchId);
  assert.equal(second.regenerated, 1, 'questions are regenerated for the new batch');

  const state = JSON.parse(fs.readFileSync(ctx.statePath, 'utf8'));
  assert.equal(Object.keys(state.questions).length, 1);
});

test('propose is idempotent on resume and re-proposes after answers change', async () => {
  const ctx = setup();

  const p1 = await runPropose(opts(ctx));
  assert.equal(p1.proposalReused, false);
  assert.equal(p1.proposedConfirmed, 1);
  assert.ok(fs.existsSync(p1.proposalPath));
  assert.ok(fs.existsSync(p1.reportPath));

  const p2 = await runPropose(opts(ctx));
  assert.equal(p2.proposalReused, true);
  assert.equal(p2.proposalHash, p1.proposalHash);
  assert.equal(p2.batchId, p1.batchId);

  fs.writeFileSync(ctx.answersPath, JSON.stringify([{ row: 2, answer: SUFFICIENT }]));
  const p3 = await runPropose(opts(ctx));
  assert.equal(p3.proposalReused, false);
  assert.equal(p3.proposedConfirmed, 2);
  assert.notEqual(p3.proposalHash, p1.proposalHash);
  assert.equal(p3.batchId, p1.batchId);

  const proposal = JSON.parse(fs.readFileSync(p3.proposalPath, 'utf8'));
  assert.deepEqual(proposal.proposedConfirmedIndexes, [1, 2]);
});

test('agent state survives a reload only when the source hash matches', () => {
  const ctx = setup();
  runInspect(opts(ctx));
  fs.writeFileSync(
    ctx.statePath,
    JSON.stringify({ ...JSON.parse(fs.readFileSync(ctx.statePath, 'utf8')), sourceHash: '0'.repeat(64) })
  );
  const result = runInspect(opts(ctx));
  assert.equal(result.resumed, false);
});
