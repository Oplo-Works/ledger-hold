import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv } from './csv.js';
import { evaluate, summarize, RULES_VERSION } from './rules.js';
import { sha256Buffer, sha256File } from './hash.js';
import { loadAnswers } from './answers.js';

export { sha256Buffer, sha256File };

export function buildProposal({ dataPath, answersPath = null }) {
  const raw = fs.readFileSync(dataPath);
  const { rows } = parseCsv(raw.toString('utf8'));
  const answers = loadAnswers(answersPath);
  const results = evaluate(rows, { answers: answers.map });
  const summary = summarize(results);
  return {
    sourcePath: dataPath,
    sourceHash: sha256Buffer(raw),
    answersPath: answers.path,
    answersHash: answers.hash,
    answersUsed: answers.count,
    rulesVersion: RULES_VERSION,
    proposedConfirmedIndexes: results
      .filter((r) => r.status === 'CONFIRMED')
      .map((r) => r.index),
    summary,
    generatedAt: new Date().toISOString(),
  };
}

export function writeProposal(proposal, proposalPath = 'proposals/ledger.proposal.json') {
  fs.mkdirSync(path.dirname(path.resolve(proposalPath)), { recursive: true });
  const body = JSON.stringify(proposal, null, 2) + '\n';
  fs.writeFileSync(proposalPath, body);
  return { path: proposalPath, hash: sha256Buffer(Buffer.from(body, 'utf8')) };
}

if (process.argv[1] && process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const dataPath = path.resolve(root, process.argv[2] ?? 'data/ledger.csv');
  const proposalPath =
    process.argv[3] ?? path.join(root, 'proposals', 'ledger.proposal.json');
  const answersArg = process.argv[4];
  const answersPath = answersArg
    ? path.resolve(root, answersArg)
    : fs.existsSync(path.join(root, 'answers.json'))
      ? path.join(root, 'answers.json')
      : null;

  const proposal = buildProposal({ dataPath, answersPath });
  const { path: out, hash } = writeProposal(proposal, proposalPath);
  const s = proposal.summary;
  console.log(`Proposal written to ${out}`);
  console.log(`  proposal sha256: ${hash}`);
  console.log(
    `Proposing ${proposal.proposedConfirmedIndexes.length} of ${s.total} rows for confirmation (HOLD: ${s.counts.HOLD}, REJECTED: ${s.counts.REJECTED})`
  );
  if (proposal.answersUsed > 0) {
    console.log(`  includes ${proposal.answersUsed} owner-cleared memo row(s); answers pinned by sha256`);
  }
  console.log('A human must run the commit gate (src/commit.js) to approve anything.');
}
