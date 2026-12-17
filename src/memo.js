import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FIREWORKS_MODEL = 'accounts/fireworks/models/deepseek-v4p1-flash-1017';
const FIREWORKS_URL = 'https://api.fireworks.ai/inference/v1/chat/completions';

const SYSTEM_PROMPT = [
  'You are Ledger Hold, a bookkeeping assistant for a small design studio.',
  'The owner wrote a vague ledger memo. Write exactly ONE short clarification question asking the owner to specify the transaction: what it was for, the date, an invoice/quote/contract number, or the amount.',
  'Write the question in the same primary language as the memo.',
  'You only ask questions. You never approve, reject, confirm, or classify any row, and you never claim any row is confirmed or safe.',
  'Respond with strict JSON only, with exactly these keys: {"question": string, "reason": string}.',
  'The "reason" explains in one sentence why the memo is unclear.',
].join(' ');

export function parseLlmJson(text) {
  if (typeof text !== 'string' || text.trim() === '') return null;
  let t = text.trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  let obj;
  try {
    obj = JSON.parse(t.slice(start, end + 1));
  } catch {
    return null;
  }
  if (typeof obj.question !== 'string' || typeof obj.reason !== 'string') return null;
  const question = obj.question.trim();
  const reason = obj.reason.trim();
  if (!question || !reason) return null;
  return { question, reason };
}

export async function askFireworks({
  row,
  apiKey,
  model = FIREWORKS_MODEL,
  fetchImpl = globalThis.fetch,
  timeoutMs = 15000,
}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(FIREWORKS_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          {
            role: 'user',
            content: [
              `memo: ${row.memo}`,
              `customer: ${row.customer}`,
              `date: ${row.date}`,
              `amount: ${row.amount}`,
              `method: ${row.method}`,
            ].join('\n'),
          },
        ],
        temperature: 0.2,
        max_tokens: 400,
        response_format: { type: 'json_object' },
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Fireworks API HTTP ${res.status}`);
    }
    const data = await res.json();
    return parseLlmJson(data?.choices?.[0]?.message?.content ?? '');
  } finally {
    clearTimeout(timer);
  }
}

export function loadRecordedResponses(fallbackPath) {
  if (!fallbackPath || !fs.existsSync(fallbackPath)) return new Map();
  let obj;
  try {
    obj = JSON.parse(fs.readFileSync(fallbackPath, 'utf8'));
  } catch {
    return new Map();
  }
  return new Map(
    Object.entries(obj).map(([k, v]) => [Number(k), v]).filter(([i, v]) => Number.isInteger(i) && v && v.question && v.reason)
  );
}

export function needsOwnerQuestion(result) {
  const reason = String(result.reason);
  return (
    result.status === 'HOLD' &&
    (reason.startsWith('unstructured memo') || reason.startsWith('owner answer insufficient'))
  );
}

export async function generateOwnerQuestions({
  results,
  apiKey = process.env.FIREWORKS_API_KEY,
  fetchImpl,
  timeoutMs = 15000,
  fallbackPath = 'data/recorded-memo-responses.json',
}) {
  const recorded = loadRecordedResponses(fallbackPath);
  const out = new Map();
  for (const r of results) {
    if (!needsOwnerQuestion(r)) continue;
    let entry = null;
    let source = 'none';
    let apiError = null;
    if (apiKey) {
      try {
        const parsed = await askFireworks({ row: r.raw, apiKey, fetchImpl, timeoutMs });
        if (parsed) {
          entry = parsed;
          source = 'api';
        } else {
          apiError = 'API returned unparseable JSON';
        }
      } catch (err) {
        apiError = err?.name === 'AbortError' ? 'API timed out' : (err?.message ?? String(err));
      }
    }
    if (!entry) {
      const rec = recorded.get(r.index);
      if (rec) {
        entry = { question: rec.question, reason: rec.reason };
        source = 'recorded';
      }
    }
    out.set(
      r.index,
      entry
        ? { ...entry, source, memo: r.memo, apiError }
        : {
            question: null,
            reason: 'no question available (API unavailable and no recorded response)',
            source: 'none',
            memo: r.memo,
            apiError,
          }
    );
  }
  return out;
}

if (process.argv[1] && process.argv[1] === fileURLToPath(import.meta.url)) {
  const csvPath = process.argv[2] ?? 'data/ledger.csv';
  const { parseCsv } = await import('./csv.js');
  const { evaluate } = await import('./rules.js');
  const { rows } = parseCsv(fs.readFileSync(path.resolve(csvPath), 'utf8'));
  const results = evaluate(rows);
  const questions = await generateOwnerQuestions({
    results,
    fallbackPath: path.resolve('data/recorded-memo-responses.json'),
  });
  for (const [idx, q] of questions) {
    console.log(`row ${idx} [${q.source}] ${q.question ?? '-'}`);
    if (q.apiError) console.log(`  api note: ${q.apiError}`);
  }
}
