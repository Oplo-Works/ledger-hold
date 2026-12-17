export function parseCsv(text) {
  const rows = [];
  let field = '';
  let row = [];
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (c !== '\r') {
      field += c;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  const nonEmpty = rows.filter((r) => r.some((f) => f.trim() !== ''));
  if (nonEmpty.length === 0) {
    return { header: [], rows: [] };
  }
  const header = nonEmpty[0].map((h) => h.trim());
  const data = nonEmpty.slice(1).map((fields, i) => {
    const obj = { __index: i + 1 };
    header.forEach((h, j) => {
      obj[h] = fields[j] ?? '';
    });
    return obj;
  });
  return { header, rows: data };
}

export function stringifyCsv(header, objects) {
  const quote = (v) => {
    const s = v == null ? '' : String(v);
    if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  };
  const lines = [header.map(quote).join(',')];
  for (const obj of objects) {
    lines.push(header.map((h) => quote(obj[h])).join(','));
  }
  return lines.join('\n') + '\n';
}
