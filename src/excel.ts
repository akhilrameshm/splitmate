// Reads a credit card statement (.xlsx or .csv), keeping which rows are highlighted.
import { toCents } from './logic';

export interface SheetRow { cells: unknown[]; text: string[]; highlight: string | null }
export interface Sheet { name: string; rows: SheetRow[] }

const WHITE = new Set(['FFFFFFFF', 'FFFFFF', '00FFFFFF']);

function fillColor(fill: unknown): string | null {
  const f = fill as { type?: string; pattern?: string; fgColor?: { argb?: string; theme?: number; indexed?: number }; bgColor?: { argb?: string }; stops?: unknown[] } | undefined;
  if (!f) return null;
  if (f.type === 'gradient') return '#ffe066';
  if (f.type !== 'pattern' || !f.pattern || f.pattern === 'none') return null;
  const c = f.fgColor ?? f.bgColor;
  if (!c) return '#ffe066';
  if ('argb' in c && c.argb) {
    if (WHITE.has(c.argb.toUpperCase())) return null;
    return '#' + c.argb.slice(-6);
  }
  if ('indexed' in c && (c.indexed === 64 || c.indexed === 9 || c.indexed === 1)) return null; // auto / white
  if ('theme' in c && (c as { theme: number; tint?: number }).theme === 0 && !(c as { tint?: number }).tint) return null; // theme white
  return '#ffe066';
}

function cellValue(v: unknown): unknown {
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    const o = v as { result?: unknown; richText?: { text: string }[]; text?: string };
    if ('result' in o) return o.result;
    if (o.richText) return o.richText.map((t) => t.text).join('');
    if ('text' in o) return o.text;
  }
  return v;
}

const asText = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : v == null ? '' : String(v).trim());

export async function readStatement(file: File): Promise<Sheet[]> {
  if (/\.csv$/i.test(file.name) || file.type === 'text/csv') {
    const rows = parseCsv(await file.text()).map((r) => ({ cells: r, text: r.map((s) => s.trim()), highlight: null }));
    return [{ name: file.name, rows }];
  }
  if (/\.xls$/i.test(file.name)) throw new Error('Old .xls files are not supported. In Excel, use File > Save As > Excel Workbook (.xlsx) and try again.');
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const sheets: Sheet[] = [];
  wb.eachSheet((ws) => {
    const rows: SheetRow[] = [];
    const width = ws.columnCount;
    ws.eachRow({ includeEmpty: false }, (row) => {
      const cells: unknown[] = [];
      let hl: string | null = null;
      for (let i = 1; i <= width; i++) {
        const cell = row.getCell(i);
        cells.push(cellValue(cell.value));
        if (!hl) hl = fillColor(cell.fill ?? cell.style?.fill);
      }
      if (cells.some((c) => asText(c) !== '')) rows.push({ cells, text: cells.map(asText), highlight: hl });
    });
    if (rows.length) sheets.push({ name: ws.name, rows });
  });
  return sheets;
}

export function parseCsv(s: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [], cur = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      if (ch === '"' && s[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(cur); cur = '';
      if (row.some((c) => c.trim())) out.push(row);
      row = [];
    } else cur += ch;
  }
  row.push(cur);
  if (row.some((c) => c.trim())) out.push(row);
  return out;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const pad = (n: number) => String(n).padStart(2, '0');

/** Australian statements use day-first dates. Returns YYYY-MM-DD or null. */
export function parseDate(v: unknown, fallbackYear = new Date().getFullYear()): string | null {
  if (v instanceof Date && !isNaN(+v)) return `${v.getUTCFullYear()}-${pad(v.getUTCMonth() + 1)}-${pad(v.getUTCDate())}`;
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + v * 86400000); // Excel serial
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }
  const s = String(v ?? '').trim().toLowerCase();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`;
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (m) {
    let y = +m[3]; if (y < 100) y += 2000;
    const d = +m[1], mo = +m[2];
    if (mo > 12 && d <= 12) return `${y}-${pad(d)}-${pad(mo)}`; // clearly month-first
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return `${y}-${pad(mo)}-${pad(d)}`;
  }
  m = s.match(/^(\d{1,2})[\s-]+([a-z]{3})[a-z]*[\s-,]*(\d{2,4})?/);
  if (m && MONTHS.includes(m[2])) {
    let y = m[3] ? +m[3] : fallbackYear; if (y < 100) y += 2000;
    return `${y}-${pad(MONTHS.indexOf(m[2]) + 1)}-${pad(+m[1])}`;
  }
  m = s.match(/^([a-z]{3})[a-z]*\s+(\d{1,2}),?\s*(\d{4})?/);
  if (m && MONTHS.includes(m[1])) return `${m[3] ? +m[3] : fallbackYear}-${pad(MONTHS.indexOf(m[1]) + 1)}-${pad(+m[2])}`;
  return null;
}

export function parseAmount(v: unknown): number | null {
  if (typeof v === 'number') return Math.round(v * 100);
  const s = String(v ?? '').trim();
  if (!s || !/\d/.test(s)) return null;
  if (!/^[(\-+]?\s*[A-Z]{0,3}\s*\$?\s*[\d,]+(\.\d+)?\s*\)?\s*(CR|DR|-)?$/i.test(s)) return null;
  let c = toCents(s.replace(/,/g, ''));
  if (/^\(.*\)$/.test(s) || /CR$/i.test(s) || /-$/.test(s)) c = -Math.abs(c);
  return c;
}

export interface Mapping { headerRow: number; date: number; desc: number; amount: number; debit: number; credit: number }

export function guessMapping(rows: SheetRow[]): Mapping {
  const m: Mapping = { headerRow: -1, date: -1, desc: -1, amount: -1, debit: -1, credit: -1 };
  for (let r = 0; r < Math.min(rows.length, 20); r++) {
    const t = rows[r].text.map((s) => s.toLowerCase());
    const find = (re: RegExp) => t.findIndex((s) => re.test(s));
    const d = find(/date/);
    if (d >= 0 && (find(/amount|debit|value/) >= 0)) {
      m.headerRow = r;
      m.date = t.findIndex((s) => /transaction date|^date$|purchase date/.test(s));
      if (m.date < 0) m.date = d;
      m.desc = find(/desc|detail|merchant|narrat|transaction$|particular|payee|name/);
      m.amount = find(/^amount|amount \(|^value/);
      m.debit = find(/debit|withdrawal|spent/);
      m.credit = find(/credit|deposit|payment/);
      if (m.amount < 0 && m.debit < 0) m.amount = find(/amount/);
      break;
    }
  }
  if (m.headerRow < 0) {
    // no header: guess from the data types of a typical row
    const sample = rows.slice(0, 10);
    const cols = Math.max(...sample.map((r) => r.cells.length));
    const score = (fn: (v: unknown) => boolean) => Array.from({ length: cols }, (_, i) => sample.filter((r) => fn(r.cells[i])).length);
    const ds = score((v) => parseDate(v) !== null);
    const as = score((v) => typeof v === 'number' || (parseAmount(v) !== null && /[.$]/.test(String(v))));
    const ts = score((v) => typeof v === 'string' && /[a-z]{3}/i.test(v) && parseDate(v) === null);
    const best = (a: number[], skip: number[] = []) => a.reduce((bi, v, i) => (!skip.includes(i) && v > (a[bi] ?? -1) ? i : bi), -1);
    m.date = best(ds);
    m.amount = best(as, [m.date]);
    m.desc = best(ts, [m.date, m.amount]);
  }
  return m;
}

export interface Txn { row: number; date: string | null; desc: string; amount: number | null; highlight: string | null }

/** Spending comes out positive; refunds/payments negative. */
export function extract(rows: SheetRow[], m: Mapping): Txn[] {
  const out: Txn[] = [];
  const start = m.headerRow + 1;
  const raw: Txn[] = [];
  for (let r = start; r < rows.length; r++) {
    const c = rows[r].cells;
    let amount: number | null = null;
    if (m.debit >= 0 || m.credit >= 0) {
      const d = m.debit >= 0 ? parseAmount(c[m.debit]) : null;
      const cr = m.credit >= 0 ? parseAmount(c[m.credit]) : null;
      if (d) amount = Math.abs(d); else if (cr) amount = -Math.abs(cr);
      if (amount === null && m.amount >= 0) amount = parseAmount(c[m.amount]);
    } else if (m.amount >= 0) amount = parseAmount(c[m.amount]);
    raw.push({ row: r, date: m.date >= 0 ? parseDate(c[m.date]) : null, desc: m.desc >= 0 ? rows[r].text[m.desc] : '', amount, highlight: rows[r].highlight });
  }
  const valid = raw.filter((t) => t.date && t.amount !== null && t.amount !== 0);
  // A single signed column: if most rows are negative, the bank shows purchases as negatives.
  if (m.debit < 0 && m.credit < 0) {
    const neg = valid.filter((t) => t.amount! < 0).length;
    if (neg > valid.length / 2) valid.forEach((t) => (t.amount = -t.amount!));
  }
  out.push(...valid);
  return out;
}
