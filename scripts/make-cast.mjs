import fs from 'node:fs';
import path from 'node:path';

const args = {};
for (let i = 2; i < process.argv.length; i += 2) {
  args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
}
const duration = Number(args.duration);
const cols = Number(args.cols ?? 120);
const rows = Number(args.rows ?? 34);
if (!args.out || !args.input || !Number.isFinite(duration)) {
  console.error('usage: make-cast.mjs --input file --out file.cast --duration seconds [--cols 120 --rows 34]');
  process.exit(1);
}

function wrap(line) {
  if (line.length <= cols - 2) return [line];
  const words = line.split(' ');
  const out = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > cols - 2 && cur) {
      out.push(cur);
      cur = '    ' + w;
    } else {
      cur = cur ? cur + ' ' + w : w;
    }
  }
  if (cur) out.push(cur);
  return out;
}

function style(prefix, text) {
  if (prefix === '$') return `\x1b[1;32m${text}\x1b[0m`;
  if (prefix === '#') return `\x1b[1;36m${text}\x1b[0m`;
  if (prefix === '==') return `\x1b[1;33m${text}\x1b[0m`;
  return text;
}

const rawLines = fs
  .readFileSync(args.input, 'utf8')
  .replace(/\r/g, '')
  .split('\n');
while (rawLines.length && rawLines[rawLines.length - 1] === '') rawLines.pop();

const lines = [];
for (const line of rawLines) {
  const prefix = line.startsWith('$ ') ? '$' : line.startsWith('# ') ? '#' : line.startsWith('== ') ? '==' : '';
  for (const part of wrap(line)) {
    lines.push(prefix && part === line ? style(prefix, part) : prefix === '$' ? `\x1b[1;32m${part}\x1b[0m` : part);
  }
}

const header = {
  version: 2,
  width: cols,
  height: rows,
  timestamp: Math.floor(Date.now() / 1000),
  env: { TERM: 'xterm-256color', SHELL: '/bin/bash' },
};

const events = [];
events.push([0.0, 'o', '\x1b[2J\x1b[H']);
const start = 0.25;
const endSpread = Math.max(0.5, duration * 0.85);
const step = lines.length > 1 ? (endSpread - start) / (lines.length - 1) : 0;
lines.forEach((line, i) => {
  events.push([Number((start + step * i).toFixed(3)), 'o', line + '\r\n']);
});
events.push([Number(duration.toFixed(3)), 'o', '']);

fs.mkdirSync(path.dirname(path.resolve(args.out)), { recursive: true });
fs.writeFileSync(args.out, [JSON.stringify(header), ...events.map((e) => JSON.stringify(e))].join('\n') + '\n');
console.log(`cast ${args.out}: ${duration}s, ${lines.length} lines`);
