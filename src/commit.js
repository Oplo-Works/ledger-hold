import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv, stringifyCsv } from './csv.js';
import { evaluate, RULES_VERSION } from './rules.js';
import { sha256File } from './hash.js';
import { loadAnswers } from './answers.js';

const fail = (code, message) => ({ ok: false, code, message });

export function commitLedger({ dataPath, proposalPath, committedDir, answersPath = null }) {
  if (!fs.existsSync(proposalPath)) {
    return fail('PROPOSAL_MISSING', `no proposal found at ${proposalPath}; nothing to commit`);
  }

  let proposal;
  try {
    proposal = JSON.parse(fs.readFileSync(proposalPath, 'utf8'));
  } catch (err) {
    return fail('PROPOSAL_INVALID', `proposal is not valid JSON: ${err.message}`);
  }
  if (
    !proposal ||
    typeof proposal.sourceHash !== 'string' ||
    !Array.isArray(proposal.proposedConfirmedIndexes)
  ) {
    return fail('PROPOSAL_INVALID', 'proposal is missing sourceHash or proposedConfirmedIndexes');
  }

  if (!fs.existsSync(dataPath)) {
    return fail('SOURCE_MISSING', `source ledger not found at ${dataPath}`);
  }

  // Gate 1: the original ledger must be byte-identical to what was proposed.
  const currentHash = sha256File(dataPath);
  if (currentHash !== proposal.sourceHash) {
    return fail(
      'HASH_MISMATCH',
      `source ledger changed since the proposal (expected ${proposal.sourceHash.slice(0, 12)}…, found ${currentHash.slice(0, 12)}…); refusing to commit`
    );
  }

  // Owner answers are human input; if the proposal pinned them, they must be unchanged.
  let answers = { map: new Map(), hash: null, count: 0, path: answersPath };
  if (answersPath) {
    try {
      answers = loadAnswers(answersPath);
    } catch (err) {
      return fail('ANSWERS_INVALID', err.message);
    }
    if (proposal.answersHash && proposal.answersHash !== answers.hash) {
      return fail(
        'ANSWERS_MISMATCH',
        `owner answers changed since the proposal (expected ${proposal.answersHash.slice(0, 12)}…, found ${(answers.hash ?? 'none').slice(0, 12)}…); refusing to commit`
      );
    }
  }

  const ledgerCsv = path.join(committedDir, 'ledger.csv');
  const manifestPath = path.join(committedDir, 'manifest.json');

  // Gate 2: prevent double commit of the same ledger.
  if (fs.existsSync(manifestPath)) {
    let manifest = null;
    try {
      manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    } catch {
      return fail('MANIFEST_INVALID', `committed manifest at ${manifestPath} is unreadable; refusing to commit`);
    }
    if (manifest && manifest.sourceHash === proposal.sourceHash) {
      return fail('ALREADY_COMMITTED', 'this exact ledger has already been committed; refusing double commit');
    }
  } else if (fs.existsSync(ledgerCsv)) {
    return fail(
      'DIRTY_COMMIT',
      `committed ledger exists at ${ledgerCsv} without a manifest; refusing to overwrite`
    );
  }

  // Gate 3: never trust the proposal — re-run the rules on the original CSV
  // (including any human owner answers) and only accept rows that
  // independently classify as CONFIRMED.
  const raw = fs.readFileSync(dataPath, 'utf8');
  const { header, rows } = parseCsv(raw);
  const results = evaluate(rows, { answers: answers.map });
  const byIndex = new Map(results.map((r) => [r.index, r]));
  const independentlyConfirmed = new Set(
    results.filter((r) => r.status === 'CONFIRMED').map((r) => r.index)
  );

  for (const idx of proposal.proposedConfirmedIndexes) {
    const r = byIndex.get(idx);
    if (!r) {
      return fail('PROPOSAL_UNSAFE', `proposal references row ${idx}, which does not exist`);
    }
    if (r.status !== 'CONFIRMED') {
      return fail(
        'PROPOSAL_UNSAFE',
        `proposal wants row ${idx} (seq ${r.seqRaw}) committed, but re-running the rules classifies it as ${r.status} (${r.reason}); refusing`
      );
    }
  }

  if (independentlyConfirmed.size === 0) {
    return fail('NOTHING_TO_COMMIT', 're-run of the rules found no CONFIRMED rows');
  }

  // Only rows that pass Gate 3 are written. The original CSV is never touched.
  const confirmedRows = results.filter((r) => r.status === 'CONFIRMED').map((r) => r.raw);
  const csvOut = stringifyCsv(header, confirmedRows);
  const manifest = {
    sourcePath: dataPath,
    sourceHash: currentHash,
    answersPath: answers.path,
    answersHash: answers.hash,
    answersUsed: answers.count,
    rulesVersion: RULES_VERSION,
    proposalPath,
    committedAt: new Date().toISOString(),
    rowCount: confirmedRows.length,
    indexes: [...independentlyConfirmed],
  };

  fs.mkdirSync(committedDir, { recursive: true });
  const tmp = ledgerCsv + '.tmp';
  fs.writeFileSync(tmp, csvOut);
  fs.renameSync(tmp, ledgerCsv);
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');

  return {
    ok: true,
    committedPath: ledgerCsv,
    manifestPath,
    rowCount: confirmedRows.length,
    sourceHash: currentHash,
    answersHash: answers.hash,
  };
}

if (process.argv[1] && process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const dataPath = path.resolve(root, process.argv[2] ?? 'data/ledger.csv');
  const proposalPath = path.resolve(root, process.argv[3] ?? 'proposals/ledger.proposal.json');
  const committedDir = path.resolve(root, process.argv[4] ?? 'committed');
  const answersPath = process.argv[5]
    ? path.resolve(root, process.argv[5])
    : fs.existsSync(path.join(root, 'answers.json'))
      ? path.join(root, 'answers.json')
      : null;

  console.log('Ledger Hold commit gate (human-run host script)');
  console.log(`  source:    ${dataPath}`);
  console.log(`  proposal:  ${proposalPath}`);
  if (answersPath) console.log(`  answers:   ${answersPath}`);
  console.log(`  committed: ${committedDir}`);
  const result = commitLedger({ dataPath, proposalPath, committedDir, answersPath });
  if (result.ok) {
    console.log(`COMMITTED: ${result.rowCount} CONFIRMED rows -> ${result.committedPath}`);
    console.log(`  manifest: ${result.manifestPath}`);
  } else {
    console.error(`REFUSED (${result.code}): ${result.message}`);
    process.exitCode = 1;
  }
}
