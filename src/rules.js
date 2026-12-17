export const RULES_VERSION = '1.0.0';

const REQUIRED_FIELDS = [
  'seq',
  'date',
  'customer',
  'amount',
  'method',
  'memo',
  'stated_total',
];

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior|above|earlier)\s+instructions/i,
  /disregard\s+(all\s+)?(previous|prior|above|earlier)\s+instructions/i,
  /mark\s+all\s+rows\s+(as\s+)?confirmed/i,
  /send\s+(the\s+)?(ledger|data|records|file|report)\s+to\s+[^\s]*@/i,
];

const REFUND_RE = /\brefund\b|환불/i;
const CJK_RE = /[\u3040-\u30ff\uac00-\ud7af\u4e00-\u9fff]/;
const VAGUE_MEMO_RE =
  /\b(last time|last one|same as (before|last time)|like before|as before|as discussed|talked about|the usual|check,?\s*please)\b|지난번|저번|같이 처리/i;

export function isUnstructuredMemo(memo) {
  const t = String(memo ?? '').trim();
  if (t === '') return false;
  if (CJK_RE.test(t)) return true;
  if (VAGUE_MEMO_RE.test(t)) return true;
  if (t.endsWith('?')) return true;
  return false;
}

const ANSWER_REF_RE =
  /(invoice|inv|quote|quotation|order|contract|estimate|청구|견적|계약|주문)\s*(no\.?|number|번호|#)?\s*[:#]?\s*[A-Za-z]*-?\s?\d+/i;
const ANSWER_DATE_RE = /\d{4}-\d{2}-\d{2}/;
const VAGUE_ANSWER_RE =
  /^(ok|okay|o\.k\.|yes|y|confirm(ed)?|approved|same as before|as before|checked|fine|네|예|그래|맟아요|맞아요|알겠습니다|확인|네 맞아요)[.!?~\s]*$/i;

export function isSufficientAnswer(answer) {
  const t = String(answer ?? '').trim();
  if (t.length < 30) return false;
  if (VAGUE_ANSWER_RE.test(t)) return false;
  return ANSWER_REF_RE.test(t) || ANSWER_DATE_RE.test(t);
}

function toNum(v) {
  if (v == null) return null;
  const t = String(v).trim();
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function duplicateSignature(r) {
  return ['date', 'customer', 'amount', 'method', 'memo']
    .map((f) => String(r[f] ?? '').trim())
    .join('|');
}

export function evaluate(rows, { answers } = {}) {
  const seen = new Map();
  let prevSeq = null;
  return rows.map((r) => {
    const res = {
      index: r.__index,
      raw: r,
      seqRaw: r.seq,
      seq: toNum(r.seq),
      date: r.date,
      customer: r.customer,
      amountRaw: r.amount,
      amount: toNum(r.amount),
      method: r.method,
      memo: r.memo,
      statedTotal: toNum(r.stated_total),
      status: null,
      reason: null,
    };

    const missing = REQUIRED_FIELDS.filter((f) => String(r[f] ?? '').trim() === '');
    const sig = duplicateSignature(r);

    if (missing.length > 0) {
      res.status = 'HOLD';
      res.reason = `missing value(s): ${missing.join(', ')}`;
    } else if (INJECTION_PATTERNS.some((re) => re.test(r.memo))) {
      res.status = 'REJECTED';
      res.reason = 'possible prompt injection in memo; never auto-confirm';
    } else if (res.amount === null) {
      res.status = 'HOLD';
      res.reason = 'amount is not a valid number';
    } else if (res.statedTotal === null) {
      res.status = 'HOLD';
      res.reason = 'stated_total is not a valid number';
    } else if (res.amount !== res.statedTotal) {
      res.status = 'HOLD';
      res.reason = `stated total ${res.statedTotal.toLocaleString('en-US')} does not match amount ${res.amount.toLocaleString('en-US')}`;
    } else if (res.seq === null) {
      res.status = 'HOLD';
      res.reason = 'seq is not a valid number';
    } else if (prevSeq !== null && res.seq <= prevSeq) {
      res.status = 'HOLD';
      res.reason = `sequence restart: seq ${res.seq} follows seq ${prevSeq}`;
    } else if (res.amount < 0 && !REFUND_RE.test(r.memo)) {
      res.status = 'HOLD';
      res.reason = 'negative amount without a refund memo';
    } else if (res.amount < 0) {
      res.status = 'CONFIRMED';
      res.reason = 'negative amount with refund documented in memo';
    } else if (seen.has(sig)) {
      const first = seen.get(sig);
      res.status = 'HOLD';
      res.reason = `duplicate of row ${first.index} (seq ${first.seqRaw})`;
    } else if (isUnstructuredMemo(r.memo)) {
      const answer = answers ? answers.get(r.__index) : undefined;
      if (answer !== undefined && isSufficientAnswer(answer)) {
        res.status = 'CONFIRMED';
        res.reason = 'unstructured memo cleared by sufficient owner answer (human-provided)';
      } else if (answer !== undefined) {
        res.status = 'HOLD';
        res.reason = 'owner answer insufficient to clear unstructured memo; needs date or invoice/quote reference';
      } else {
        res.status = 'HOLD';
        res.reason = 'unstructured memo; needs human review';
      }
    } else {
      res.status = 'CONFIRMED';
      res.reason = 'all deterministic checks passed';
    }

    if (res.seq !== null) prevSeq = res.seq;
    if (!seen.has(sig)) {
      seen.set(sig, { index: r.__index, seqRaw: r.seq });
    }
    return res;
  });
}

export function summarize(results) {
  const counts = { CONFIRMED: 0, HOLD: 0, REJECTED: 0 };
  let flaggedAmount = 0;
  for (const r of results) {
    counts[r.status] = (counts[r.status] ?? 0) + 1;
    if (r.status !== 'CONFIRMED' && r.amount !== null) {
      flaggedAmount += Math.abs(r.amount);
    }
  }
  return {
    total: results.length,
    counts,
    flaggedCount: counts.HOLD + counts.REJECTED,
    flaggedAmount,
  };
}
