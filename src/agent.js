import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parseCsv } from './csv.js';
import { evaluate, summarize } from './rules.js';
import { generateOwnerQuestions, needsOwnerQuestion } from './memo.js';
import { buildProposal, writeProposal } from './propose.js';
import { writeReport } from './report.js';
import { sha256File, sha256Buffer } from './hash.js';
import { loadAnswers } from './answers.js';

const AGENT_NOTE =
  'agent cannot commit; committing is human-only on the host (node src/commit.js)';
const PROPOSE_NOTE =
  'proposal staged; committing is human-only on the host (node src/commit.js)';

const DEFAULTS = {
  csvPath: 'data/ledger.csv',
  answersPath: 'answers.json',
  statePath: 'state.json',
  proposalPath: 'proposals/ledger.proposal.json',
  reportPath: 'report.html',
};

function nowIso() {
  return new Date().toISOString();
}

function newBatchId() {
  return (
    'lh-' +
    nowIso().replace(/[-:TZ.]/g, '').slice(0, 14) +
    '-' +
    crypto.randomBytes(3).toString('hex')
  );
}

function loadState(statePath) {
  if (!fs.existsSync(statePath)) return null;
  try {
    const s = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    return s && s.batchId && s.sourceHash ? s : null;
  } catch {
    return null;
  }
}

function saveState(statePath, state) {
  fs.mkdirSync(path.dirname(path.resolve(statePath)), { recursive: true });
  state.updatedAt = nowIso();
  fs.writeFileSync(statePath, JSON.stringify(state, null, 2) + '\n');
}

function openBatch({ csvPath, answersPath, statePath }) {
  const sourceHash = sha256File(csvPath);
  const answers = loadAnswers(fs.existsSync(answersPath) ? answersPath : null);
  const prev = loadState(statePath);
  const resumed = !!(prev && prev.sourceHash === sourceHash);
  const state = resumed
    ? prev
    : {
        batchId: newBatchId(),
        sourceHash,
        createdAt: nowIso(),
        questions: {},
        answersSeen: {},
        stages: {},
      };
  const rows = parseCsv(fs.readFileSync(csvPath, 'utf8')).rows;
  const prevAnswersHash = state.answersHash ?? null;
  return { state, resumed, rows, answers, sourceHash, prevAnswersHash };
}

function syncState(state, results, answers) {
  state.statuses = results.map((r) => ({
    index: r.index,
    seq: r.seqRaw,
    status: r.status,
    reason: r.reason,
  }));
  state.answersHash = answers.hash;
  state.answersSeen = Object.fromEntries(
    [...answers.map].map(([i, a]) => [i, sha256Buffer(Buffer.from(a, 'utf8'))])
  );
}

export function runInspect(opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const { state, resumed, rows, answers, sourceHash } = openBatch(o);
  const results = evaluate(rows, { answers: answers.map });
  syncState(state, results, answers);
  state.stages.inspectedAt = nowIso();
  saveState(o.statePath, state);
  const s = summarize(results);
  return {
    command: 'inspect',
    batchId: state.batchId,
    resumed,
    sourceHash,
    total: s.total,
    counts: s.counts,
    flaggedAmount: s.flaggedAmount,
    rows: state.statuses,
    holdRows: state.statuses.filter((r) => r.status === 'HOLD'),
    rejectedRows: state.statuses.filter((r) => r.status === 'REJECTED'),
    statePath: o.statePath,
    note: AGENT_NOTE,
  };
}

export async function runAsk(opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const { state, resumed, rows, answers, sourceHash } = openBatch(o);
  const results = evaluate(rows, { answers: answers.map });
  syncState(state, results, answers);

  const pending = results.filter(needsOwnerQuestion);
  const toGenerate = pending.filter((r) => !state.questions[r.index]);
  let regenerated = 0;
  if (toGenerate.length > 0) {
    const fresh = await generateOwnerQuestions({
      results: toGenerate,
      fallbackPath: o.fallbackPath,
    });
    for (const [idx, q] of fresh) {
      state.questions[idx] = { ...q, generatedAt: nowIso() };
      regenerated++;
    }
  }
  state.stages.askedAt = nowIso();
  saveState(o.statePath, state);
  return {
    command: 'ask',
    batchId: state.batchId,
    resumed,
    regenerated,
    sourceHash,
    questions: pending.map((r) => ({
      index: r.index,
      seq: r.seqRaw,
      memo: r.memo,
      ...(state.questions[r.index] ?? { question: null, reason: 'unavailable', source: 'none' }),
    })),
    answersSeen: state.answersSeen,
    statePath: o.statePath,
    note: 'relay these questions to the owner; answers must be human-written in answers.json',
  };
}

export async function runPropose(opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const { state, resumed, rows, answers, sourceHash, prevAnswersHash } = openBatch(o);
  const before = evaluate(rows);
  const results = evaluate(rows, { answers: answers.map });
  const confirmedCount = results.filter((r) => r.status === 'CONFIRMED').length;

  const reusable =
    state.stages.proposalHash &&
    state.stages.proposalPath &&
    fs.existsSync(state.stages.proposalPath) &&
    state.stages.proposedConfirmed === confirmedCount &&
    prevAnswersHash === answers.hash;

  if (reusable) {
    syncState(state, results, answers);
    saveState(o.statePath, state);
    return {
      command: 'propose',
      batchId: state.batchId,
      resumed,
      proposalReused: true,
      proposalPath: state.stages.proposalPath,
      proposalHash: state.stages.proposalHash,
      reportPath: state.stages.reportPath,
      counts: summarize(results).counts,
      proposedConfirmed: confirmedCount,
      statePath: o.statePath,
      note: PROPOSE_NOTE,
    };
  }

  const proposal = buildProposal({ dataPath: o.csvPath, answersPath: o.answersPath });
  const { path: proposalPath, hash: proposalHash } = writeProposal(proposal, o.proposalPath);
  const questionsMap = new Map(
    Object.entries(state.questions).map(([i, q]) => [Number(i), q])
  );
  writeReport(results, o.reportPath, {
    sourcePath: o.csvPath,
    sourceHash,
    proposalHash,
    questions: questionsMap,
    before,
    answers: answers.map,
    answersHash: answers.hash,
  });

  syncState(state, results, answers);
  state.stages = {
    ...state.stages,
    proposedAt: nowIso(),
    proposalPath,
    proposalHash,
    reportPath: o.reportPath,
    proposedConfirmed: confirmedCount,
    answersHash: answers.hash,
  };
  saveState(o.statePath, state);
  return {
    command: 'propose',
    batchId: state.batchId,
    resumed,
    proposalReused: false,
    proposalPath,
    proposalHash,
    reportPath: o.reportPath,
    counts: summarize(results).counts,
    proposedConfirmed: confirmedCount,
    statePath: o.statePath,
    note: PROPOSE_NOTE,
  };
}

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const opts = {};
  for (let i = 0; i + 1 < rest.length; i += 2) {
    const key = rest[i]?.replace(/^--/, '');
    if (key) opts[key] = rest[i + 1];
  }
  return { command, opts };
}

if (process.argv[1] && process.argv[1] === fileURLToPath(import.meta.url)) {
  const { command, opts } = parseArgs(process.argv.slice(2));
  try {
    let result;
    if (command === 'inspect') result = runInspect(opts);
    else if (command === 'ask') result = await runAsk(opts);
    else if (command === 'propose') result = await runPropose(opts);
    else {
      console.error(
        JSON.stringify({ error: `unknown command "${command ?? ''}"; use inspect | ask | propose` })
      );
      process.exitCode = 1;
    }
    if (result) console.log(JSON.stringify(result, null, 2));
  } catch (err) {
    console.error(JSON.stringify({ error: err?.message ?? String(err) }));
    process.exitCode = 1;
  }
}
