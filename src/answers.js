import fs from 'node:fs';
import { sha256Buffer } from './hash.js';

export function loadAnswers(answersPath) {
  if (!answersPath || !fs.existsSync(answersPath)) {
    return { map: new Map(), hash: null, count: 0, path: answersPath ?? null, raw: null };
  }
  const raw = fs.readFileSync(answersPath);
  let parsed;
  try {
    parsed = JSON.parse(raw.toString('utf8'));
  } catch (err) {
    throw new Error(`answers file ${answersPath} is not valid JSON: ${err.message}`);
  }
  const entries = Array.isArray(parsed)
    ? parsed
    : Object.entries(parsed).map(([row, value]) =>
        typeof value === 'string' ? { row: Number(row), answer: value } : { ...value, row: Number(value.row ?? row) }
      );
  const map = new Map();
  for (const e of entries) {
    const idx = Number(e?.row);
    if (Number.isInteger(idx) && String(e?.answer ?? '').trim() !== '') {
      map.set(idx, String(e.answer));
    }
  }
  return { map, hash: sha256Buffer(raw), count: map.size, path: answersPath, raw };
}
