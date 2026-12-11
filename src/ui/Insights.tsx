import { useState } from 'react';
import { list, useStore } from '../store';
import { catEmoji, money, owedShares, toHome } from '../logic';
import { Header, back } from './common';

export function Insights() {
  const { settings } = useStore();
  const meId = settings.meId!;
  const home = settings.homeCurrency;
  const [scope, setScope] = useState<'mine' | 'all'>('mine');
  const byMonth: Record<string, Record<string, number>> = {};
  for (const e of list('expenses')) {
    if (e.kind !== 'expense') continue;
    const v = scope === 'mine' ? toHome(owedShares(e)[meId] ?? 0, e.rate) : toHome(e.amount, e.rate);
    if (!v) continue;
    const m = e.date.slice(0, 7);
    (byMonth[m] ??= {})[e.category] = (byMonth[m][e.category] ?? 0) + v;
  }
  const months: string[] = [];
  const d = new Date(); d.setDate(1);
  for (let i = 0; i < 12; i++) { months.unshift(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`); d.setMonth(d.getMonth() - 1); }
  const totals = months.map((m) => Object.values(byMonth[m] ?? {}).reduce((s, v) => s + v, 0));
  const max = Math.max(1, ...totals);
  const [sel, setSel] = useState(months[11]);
  const cats = Object.entries(byMonth[sel] ?? {}).sort((a, b) => b[1] - a[1]);
  const selTotal = cats.reduce((s, [, v]) => s + v, 0);
  const label = (m: string) => new Date(m + '-01').toLocaleDateString('en-AU', { month: 'short' });
  const avg = totals.filter(Boolean).length ? totals.reduce((s, v) => s + v, 0) / totals.filter(Boolean).length : 0;

  return (
    <>
      <Header title="Spending" onBack={() => back()} />
      <div className="seg">
        <button className={scope === 'mine' ? 'on' : ''} onClick={() => setScope('mine')}>My share</button>
        <button className={scope === 'all' ? 'on' : ''} onClick={() => setScope('all')}>Total spend</button>
      </div>
      <div className="card pad">
        <div className="chart">
          {months.map((m, i) => (
            <button key={m} className={`col ${m === sel ? 'sel' : ''}`} onClick={() => setSel(m)} title={money(totals[i], home)}>
              <i style={{ height: `${(totals[i] / max) * 100}%` }} />
              <span>{label(m)}</span>
            </button>
          ))}
        </div>
        <small className="muted">Monthly average {money(Math.round(avg), home)}</small>
      </div>
      <h2>{new Date(sel + '-01').toLocaleDateString('en-AU', { month: 'long', year: 'numeric' })} · {money(selTotal, home)}</h2>
      <div className="card pad">
        {cats.map(([c, v]) => (
          <div key={c} className="bar">
            <span>{catEmoji(c)} {c} <small className="muted">{Math.round((v / selTotal) * 100)}%</small></span><span>{money(v, home)}</span>
            <i style={{ width: `${(v / (cats[0]?.[1] || 1)) * 100}%` }} />
          </div>
        ))}
        {!cats.length && <span className="muted">No spending this month.</span>}
      </div>
    </>
  );
}
