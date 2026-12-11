import { useState } from 'react';
import type { Expense } from '../types';
import { getData, getSettings, list, personName, useStore } from '../store';
import { CATEGORIES, catEmoji, fmtDate, money, owedShares, toHome } from '../logic';
import { Header, go } from './common';
import { download, expensesCsv, printReport } from '../export';

export function ExpenseRow({ e }: { e: Expense }) {
  const meId = getSettings().meId!;
  const home = getSettings().homeCurrency;
  const owed = owedShares(e);
  const paid = e.paidBy[meId] ?? 0;
  const mine = toHome(paid - (owed[meId] ?? 0), e.rate);
  const payers = Object.keys(e.paidBy);
  const group = e.groupId ? getData().groups[e.groupId] : null;
  if (e.kind === 'payment') {
    const to = Object.keys(e.split)[0];
    return (
      <button className="row" onClick={() => go(`/expense/${e.id}`)}>
        <span className="cat">💸</span>
        <div className="grow"><b>{personName(payers[0])} paid {personName(to)}</b><small>{fmtDate(e.date)}{group ? ` · ${group.name}` : ''}</small></div>
        <span className="muted">{money(toHome(e.amount, e.rate), home)}</span>
      </button>
    );
  }
  const involved = paid || owed[meId];
  return (
    <button className="row" onClick={() => go(`/expense/${e.id}`)}>
      <span className="cat">{catEmoji(e.category)}</span>
      <div className="grow">
        <b>{e.description || 'Expense'}{e.receipt ? ' 📎' : ''}{e.recurringId ? ' 🔁' : ''}</b>
        <small>{fmtDate(e.date)} · {payers.length > 1 ? 'several people' : personName(payers[0] ?? '')} paid {money(e.amount, e.currency)}{group ? ` · ${group.name}` : ''}</small>
      </div>
      <div className="amt">
        {!involved ? <small className="muted">not involved</small>
          : Math.abs(mine) < 1 ? <small className="muted">no balance</small>
          : <><small className={mine > 0 ? 'pos' : 'neg'}>{mine > 0 ? 'you lent' : 'you borrowed'}</small><b className={mine > 0 ? 'pos' : 'neg'}>{money(mine, home)}</b></>}
      </div>
    </button>
  );
}

export function Activity() {
  useStore();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [month, setMonth] = useState('');
  const all = list('expenses').sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt - a.updatedAt);
  const months = [...new Set(all.map((e) => e.date.slice(0, 7)))];
  const shown = all.filter((e) =>
    (!q || `${e.description} ${e.notes ?? ''}`.toLowerCase().includes(q.toLowerCase())) &&
    (!cat || e.category === cat) && (!month || e.date.startsWith(month)));
  const meId = getSettings().meId!;
  const myTotal = shown.filter((e) => e.kind === 'expense').reduce((s, e) => s + toHome(owedShares(e)[meId] ?? 0, e.rate), 0);
  const home = getSettings().homeCurrency;

  return (
    <>
      <Header title="Activity" right={
        <>
          <button className="icon" title="Export CSV" onClick={() => download(`splitmate-${month || 'all'}.csv`, expensesCsv(shown))}>⬇︎</button>
          <button className="icon" title="PDF report" onClick={() => printReport(`SplitMate report${month ? ' ' + month : ''}`, shown, [['Expenses', String(shown.length)], ['Your share', money(myTotal, home)]])}>🖨</button>
        </>
      } />
      <div className="filters">
        <input placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">All categories</option>
          {Object.keys(CATEGORIES).map((c) => <option key={c}>{c}</option>)}
        </select>
        <select value={month} onChange={(e) => setMonth(e.target.value)}>
          <option value="">All months</option>
          {months.map((m) => <option key={m} value={m}>{new Date(m + '-01').toLocaleDateString('en-AU', { month: 'short', year: 'numeric' })}</option>)}
        </select>
      </div>
      <p className="muted small pad-x">{shown.length} items · your share {money(myTotal, home)}</p>
      <div className="card list">
        {shown.slice(0, 300).map((e) => <ExpenseRow key={e.id} e={e} />)}
        {!shown.length && <div className="pad muted">Nothing here.</div>}
      </div>
    </>
  );
}
