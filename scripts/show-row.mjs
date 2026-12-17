import fs from 'node:fs';
import { parseCsv } from '../src/csv.js';

const idx = Number(process.argv[2]);
const csvPath = process.argv[3] ?? 'data/ledger.csv';
const { rows } = parseCsv(fs.readFileSync(csvPath, 'utf8'));
const r = rows.find((x) => x.__index === idx);
if (!r) {
  console.error(`row ${idx} not found in ${csvPath}`);
  process.exit(1);
}
for (const k of ['seq', 'date', 'customer', 'amount', 'method', 'memo', 'stated_total']) {
  console.log(`${k.padEnd(13)} ${r[k]}`);
}
