import type { Expense } from './types';
import { getData, getSettings, personName } from './store';
import { fmtDate, money, owedShares, toHome } from './logic';

const esc = (s: unknown) => { const v = String(s ?? ''); return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };

export function expensesCsv(expenses: Expense[]): string {
  const d = getData();
  const meId = getSettings().meId;
  const home = getSettings().homeCurrency;
  const head = ['Date', 'Description', 'Category', 'Group', 'Amount', 'Currency', `Amount (${home})`, 'Paid by', 'Split', `Your share (${home})`, 'Notes'];
  const rows = expenses.map((e) => {
    const owed = owedShares(e);
    return [e.date, e.kind === 'payment' ? 'Payment' : e.description, e.category, e.groupId ? d.groups[e.groupId]?.name : '',
      (e.amount / 100).toFixed(2), e.currency, (toHome(e.amount, e.rate) / 100).toFixed(2),
      Object.entries(e.paidBy).map(([p, c]) => `${d.people[p]?.name ?? '?'} ${(c / 100).toFixed(2)}`).join('; '),
      Object.entries(owed).map(([p, c]) => `${d.people[p]?.name ?? '?'} ${(c / 100).toFixed(2)}`).join('; '),
      meId ? (toHome(owed[meId] ?? 0, e.rate) / 100).toFixed(2) : '', e.notes ?? ''];
  });
  return [head, ...rows].map((r) => r.map(esc).join(',')).join('\n');
}

export function download(name: string, content: string, type = 'text/csv') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** Opens a printable report; the browser's Print dialog offers "Save as PDF". */
export function printReport(title: string, expenses: Expense[], summary: [string, string][]) {
  const home = getSettings().homeCurrency;
  const meId = getSettings().meId;
  const rows = expenses.map((e) => {
    const share = meId ? owedShares(e)[meId] ?? 0 : 0;
    return `<tr><td>${fmtDate(e.date)}</td><td>${e.kind === 'payment' ? 'Payment' : escapeHtml(e.description)}</td><td>${e.category}</td>
      <td>${Object.keys(e.paidBy).map(personName).join(', ')}</td><td class=r>${money(e.amount, e.currency)}</td><td class=r>${money(toHome(share, e.rate), home)}</td></tr>`;
  }).join('');
  const w = window.open('', '_blank');
  if (!w) return alert('Please allow pop-ups to create the PDF.');
  w.document.write(`<!doctype html><title>${escapeHtml(title)}</title><style>
    body{font:13px system-ui;margin:24px;color:#111} h1{font-size:20px} table{width:100%;border-collapse:collapse;margin-top:12px}
    td,th{border-bottom:1px solid #ddd;padding:6px;text-align:left} .r{text-align:right} .sum td{border:none;padding:2px 12px 2px 0}
  </style><h1>${escapeHtml(title)}</h1><p>Generated ${new Date().toLocaleString('en-AU')}</p>
  <table class=sum>${summary.map(([a, b]) => `<tr><td>${escapeHtml(a)}</td><td><b>${escapeHtml(b)}</b></td></tr>`).join('')}</table>
  <table><tr><th>Date</th><th>Description</th><th>Category</th><th>Paid by</th><th class=r>Amount</th><th class=r>Your share</th></tr>${rows}</table>
  <script>setTimeout(()=>print(),300)</script>`);
  w.document.close();
}

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

export async function shareText(text: string) {
  if (navigator.share) {
    try { await navigator.share({ text }); return 'shared'; } catch { /* cancelled */ }
  }
  await navigator.clipboard.writeText(text);
  return 'copied';
}
