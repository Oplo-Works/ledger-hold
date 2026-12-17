import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv } from './csv.js';
import { evaluate, summarize, RULES_VERSION } from './rules.js';
import { loadAnswers } from './answers.js';

function esc(s) {
  return String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function fmtAmount(n) {
  if (n === null || n === undefined) return '—';
  return n.toLocaleString('en-US');
}

function badge(status) {
  const cls = String(status).toLowerCase();
  return `<span class="badge badge-${cls}">${esc(status)}</span>`;
}

function shortHash(h) {
  return h ? `${esc(h.slice(0, 16))}…` : 'not generated';
}

function renderQaSection(results, meta) {
  const questions = meta.questions ?? new Map();
  const answers = meta.answers ?? new Map();
  const before = meta.before ?? null;
  const byIndex = new Map(results.map((r) => [r.index, r]));
  const beforeByIndex = before ? new Map(before.map((r) => [r.index, r])) : null;
  const indexes = [...new Set([...questions.keys(), ...answers.keys()])].sort((a, b) => a - b);
  if (indexes.length === 0) return '';

  const rowsHtml = indexes
    .map((idx) => {
      const r = byIndex.get(idx);
      if (!r) return '';
      const b = beforeByIndex?.get(idx) ?? r;
      const q = questions.get(idx);
      const a = answers.get(idx);
      const qCell = q?.question
        ? `${esc(q.question)}<div class="src">source: <b>${esc(q.source)}</b>${q.apiError ? ` (api: ${esc(q.apiError)})` : ''}</div>`
        : '<span class="missing">no question available</span>';
      const aCell = a ? esc(a) : '<span class="pending">awaiting owner answer</span>';
      const changed = b.status !== r.status;
      return `<tr${changed ? ' class="changed"' : ''}>
        <td class="num">${idx}</td>
        <td class="memo">${esc(r.memo)}</td>
        <td class="memo">${qCell}</td>
        <td class="memo">${aCell}</td>
        <td>${badge(b.status)}</td>
        <td>${badge(r.status)}${changed && r.status === 'CONFIRMED' ? '<div class="src">cleared by owner answer + rules</div>' : ''}</td>
      </tr>`;
    })
    .join('\n');

  return `
  <h2>Owner questions &amp; answers</h2>
  <p class="note">The agent asks; only the owner answers. An LLM question can never change a status.</p>
  <table>
    <thead>
      <tr><th>Row</th><th>Memo</th><th>Owner question (agent)</th><th>Owner answer (human)</th><th>Before</th><th>After</th></tr>
    </thead>
    <tbody>
${rowsHtml}
    </tbody>
  </table>
`;
}

function renderApprovalStrip(meta) {
  const c = meta.committed;
  if (!c) {
    return `<div class="approval approval-pending">APPROVAL STATUS: PENDING — the human commit gate (src/commit.js) has not run. Nothing is committed.</div>`;
  }
  if (c.ok) {
    return `<div class="approval approval-approved">APPROVED BY HUMAN GATE: ${c.rowCount} CONFIRMED rows committed at ${esc(c.committedAt ?? '')} — the agent never approved anything.</div>`;
  }
  return `<div class="approval approval-refused">COMMIT REFUSED (${esc(c.code)}): ${esc(c.message)}</div>`;
}

export function renderReport(results, meta = {}) {
  const s = summarize(results);
  const before = meta.before ?? null;
  const beforeByIndex = before ? new Map(before.map((r) => [r.index, r])) : null;
  const clearedByOwner = before
    ? results.filter((r) => {
        const b = beforeByIndex.get(r.index);
        return b && b.status !== 'CONFIRMED' && r.status === 'CONFIRMED';
      }).length
    : 0;
  const generatedAt = meta.generatedAt ?? new Date().toISOString();

  const rowsHtml = results
    .map((r) => {
      const cls = r.status.toLowerCase();
      return `<tr class="st-${cls}">
        <td class="num">${esc(r.seqRaw)}</td>
        <td>${esc(r.date)}</td>
        <td>${esc(r.customer) || '<span class="missing">—</span>'}</td>
        <td class="num">${esc(fmtAmount(r.amount))}</td>
        <td>${esc(r.method)}</td>
        <td class="memo">${esc(r.memo)}</td>
        <td class="num">${esc(fmtAmount(r.statedTotal))}</td>
        <td><span class="badge badge-${cls}">${r.status}</span></td>
        <td class="reason">${esc(r.reason)}</td>
      </tr>`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Ledger Hold — Review Report</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body {
    font-family: -apple-system, "Segoe UI", Roboto, "Noto Sans KR", "Noto Sans", sans-serif;
    background: #f5f7fb; color: #101828; margin: 0; padding: 24px;
  }
  .sheet { max-width: 1100px; margin: 0 auto; background: #ffffff; border: 2px solid #101828; padding: 24px 28px; }
  h1 { font-size: 26px; margin: 0 0 4px; }
  h2 { font-size: 18px; margin: 28px 0 8px; }
  .sub { color: #475467; font-size: 13px; margin-bottom: 14px; }
  .note { color: #475467; font-size: 12px; margin: 0 0 10px; }
  .banner {
    background: #dc2626; color: #ffffff; border: 2px solid #101828; border-radius: 10px;
    padding: 12px 16px; font-size: 15px; font-weight: 800; text-align: center; margin-bottom: 10px;
  }
  .approval { border: 2px solid #101828; border-radius: 10px; padding: 10px 14px; font-weight: 700; font-size: 13px; margin-bottom: 18px; }
  .approval-pending { background: #fff4e0; color: #7a2e0e; }
  .approval-approved { background: #e7f8ee; color: #05603a; }
  .approval-refused { background: #ffe9e7; color: #7a1c1c; }
  .cards { display: flex; flex-wrap: wrap; gap: 12px; margin-bottom: 20px; }
  .card { flex: 1 1 140px; border: 2px solid #101828; padding: 12px 16px; border-radius: 10px; }
  .card .label { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; }
  .card .value { font-size: 26px; font-weight: 800; line-height: 1.2; }
  .card.total { background: #eef4ff; }
  .card.confirmed { background: #e7f8ee; }
  .card.hold { background: #fff4e0; }
  .card.rejected { background: #ffe9e7; }
  .card.flagged { background: #fff4e0; }
  .card.cleared { background: #e7f8ee; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { border: 1px solid #98a2b3; padding: 6px 8px; text-align: left; vertical-align: top; }
  th { background: #101828; color: #ffffff; text-transform: uppercase; font-size: 11px; letter-spacing: .04em; }
  tbody tr:nth-child(even) { background: #f8fafc; }
  td.num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  td.memo { max-width: 320px; }
  td.reason { min-width: 180px; color: #344054; }
  tr.st-hold td { background: #fff7e8; }
  tr.st-rejected td { background: #ffefed; }
  tr.st-confirmed td { background: #f0fcf4; }
  tr.changed td { outline: 2px solid #2563eb; outline-offset: -2px; }
  .badge {
    display: inline-block; font-weight: 800; font-size: 11px; padding: 2px 8px;
    border-radius: 999px; border: 1.5px solid #101828; white-space: nowrap;
  }
  .badge-confirmed { background: #22c55e; color: #052e16; }
  .badge-hold { background: #fbbf24; color: #451a03; }
  .badge-rejected { background: #ef4444; color: #450a0a; }
  .missing { color: #b42318; font-weight: 700; }
  .pending { color: #b45309; font-weight: 700; }
  .src { color: #667085; font-size: 11px; margin-top: 4px; }
  .hashes { margin-top: 16px; border: 1px dashed #98a2b3; border-radius: 8px; padding: 10px 14px; font-size: 12px; }
  .hashes code { background: #f2f4f7; padding: 1px 6px; border-radius: 4px; word-break: break-all; }
  footer { margin-top: 16px; font-size: 11px; color: #475467; }
  @media print {
    body { background: #ffffff; padding: 0; }
    .sheet { border-width: 1px; max-width: none; }
    tr.st-hold td, tr.st-rejected td, tr.st-confirmed td { background: transparent; }
  }
</style>
</head>
<body>
<div class="sheet">
  <h1>Ledger Hold — Review Report</h1>
  <div class="sub">Source: ${esc(meta.sourcePath ?? '')} · Rules v${esc(RULES_VERSION)} · Generated ${esc(generatedAt)}</div>

  <div class="banner">AGENT DID NOT APPROVE — every CONFIRMED below is a proposal only. Only the human commit gate can commit.</div>
  ${renderApprovalStrip(meta)}

  <div class="cards">
    <div class="card total"><div class="label">Total rows</div><div class="value">${s.total}</div></div>
    <div class="card confirmed"><div class="label">Confirmed (proposed)</div><div class="value">${s.counts.CONFIRMED}</div></div>
    <div class="card hold"><div class="label">Hold</div><div class="value">${s.counts.HOLD}</div></div>
    <div class="card rejected"><div class="label">Rejected</div><div class="value">${s.counts.REJECTED}</div></div>
    <div class="card flagged"><div class="label">Flagged amount</div><div class="value">${fmtAmount(s.flaggedAmount)}</div></div>
    <div class="card cleared"><div class="label">Cleared by owner</div><div class="value">${clearedByOwner}</div></div>
  </div>

  ${renderQaSection(results, meta)}

  <h2>Ledger rows</h2>
  <table>
    <thead>
      <tr>
        <th>Seq</th><th>Date</th><th>Customer</th><th>Amount</th>
        <th>Method</th><th>Memo</th><th>Stated total</th>
        <th>Status</th><th>Reason</th>
      </tr>
    </thead>
    <tbody>
${rowsHtml}
    </tbody>
  </table>

  <div class="hashes">
    <div>Source ledger SHA-256: <code>${esc(meta.sourceHash ?? 'unknown')}</code></div>
    <div>Proposal SHA-256: <code>${shortHash(meta.proposalHash)}</code></div>
    ${meta.answersHash ? `<div>Owner answers SHA-256: <code>${esc(meta.answersHash)}</code></div>` : ''}
  </div>

  <footer>
    Prepared by Ledger Hold. Memo questions may come from an LLM, but LLM output is never an input
    to the rules: only deterministic checks plus a sufficient owner answer can produce CONFIRMED.
    The agent did not approve this ledger; a human ran the commit gate.
  </footer>
</div>
</body>
</html>
`;
}

export function writeReport(results, outPath = 'report.html', meta = {}) {
  fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
  fs.writeFileSync(outPath, renderReport(results, meta));
  return outPath;
}

export function reportFromFile(csvPath, outPath = 'report.html', answersPath = null) {
  const { rows } = parseCsv(fs.readFileSync(csvPath, 'utf8'));
  const answers = loadAnswers(answersPath);
  const before = evaluate(rows);
  const results = evaluate(rows, { answers: answers.map });
  writeReport(results, outPath, {
    sourcePath: csvPath,
    before,
    answers: answers.map,
    answersHash: answers.hash,
  });
  return { results, before, outPath };
}

if (process.argv[1] && process.argv[1] === fileURLToPath(import.meta.url)) {
  const csvPath = process.argv[2] ?? 'data/ledger.csv';
  const outPath = process.argv[3] ?? 'report.html';
  const answersPath = process.argv[4] ?? (fs.existsSync('answers.json') ? 'answers.json' : null);
  const { results, before, outPath: out } = reportFromFile(csvPath, outPath, answersPath);
  const s = summarize(results);
  const sBefore = summarize(before);
  console.log(`Report written to ${out}`);
  console.log(
    `Before answers: CONFIRMED ${sBefore.counts.CONFIRMED} / HOLD ${sBefore.counts.HOLD} / REJECTED ${sBefore.counts.REJECTED}`
  );
  console.log(
    `After answers:  CONFIRMED ${s.counts.CONFIRMED} / HOLD ${s.counts.HOLD} / REJECTED ${s.counts.REJECTED} | Flagged amount: ${s.flaggedAmount.toLocaleString('en-US')}`
  );
}
