import { useState } from 'react';
import { list, personName, useStore } from '../store';
import { catEmoji, money, owedShares, pairwise, toHome } from '../logic';
import { Amount, Avatar, Empty, Header, go } from './common';
import { ExpenseRow } from './Activity';
import { SyncBadge } from './More';

export function Home() {
  const { settings } = useStore();
  const meId = settings.meId!;
  const [view, setView] = useState<'shared' | 'personal'>('shared');
  const expenses = list('expenses');
  const pw = pairwise(expenses)[meId] ?? {};
  const friends = list('people').filter((p) => p.id !== meId)
    .map((p) => ({ p, bal: pw[p.id] ?? 0 }))
    .sort((a, b) => Math.abs(b.bal) - Math.abs(a.bal));
  const owed = friends.filter((f) => f.bal > 0).reduce((s, f) => s + f.bal, 0);
  const owe = friends.filter((f) => f.bal < 0).reduce((s, f) => s - f.bal, 0);

  return (
    <>
      <Header title="SplitMate" right={<SyncBadge />} />
      <div className="seg">
        <button className={view === 'shared' ? 'on' : ''} onClick={() => setView('shared')}>Shared</button>
        <button className={view === 'personal' ? 'on' : ''} onClick={() => setView('personal')}>My spending</button>
      </div>

      {view === 'shared' ? (
        <>
          <div className="hero">
            <div><small>You are owed</small><b className="pos">{money(owed, settings.homeCurrency)}</b></div>
            <div><small>You owe</small><b className="neg">{money(owe, settings.homeCurrency)}</b></div>
          </div>
          <div className="quick">
            <button onClick={() => go('/add')}>➕<span>Add expense</span></button>
            <button onClick={() => go('/scan')}>📷<span>Scan bill</span></button>
            <button onClick={() => go('/import')}>📊<span>Import statement</span></button>
            <button onClick={() => go('/settle')}>💸<span>Settle up</span></button>
          </div>
          <h2>Friends</h2>
          {friends.length === 0 ? (
            <Empty icon="👋">Add your wife and friends to start splitting.<br /><button className="btn" onClick={() => go('/people')}>Add people</button></Empty>
          ) : (
            <div className="card list">
              {friends.map(({ p, bal }) => (
                <button key={p.id} className="row" onClick={() => go(`/friend/${p.id}`)}>
                  <Avatar id={p.id} />
                  <div className="grow"><b>{p.name}</b><small>{Math.abs(bal) < 1 ? 'settled up' : bal > 0 ? 'owes you' : 'you owe'}</small></div>
                  {Math.abs(bal) >= 1 && <Amount cents={bal} />}
                </button>
              ))}
            </div>
          )}
          <h2>Recent</h2>
          <div className="card list">
            {expenses.sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt - a.updatedAt).slice(0, 6).map((e) => <ExpenseRow key={e.id} e={e} />)}
            {expenses.length === 0 && <div className="pad muted">No expenses yet.</div>}
          </div>
        </>
      ) : <Personal meId={meId} />}
    </>
  );
}

function Personal({ meId }: { meId: string }) {
  const { settings } = useStore();
  const now = new Date();
  const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const mine = list('expenses').filter((e) => e.kind === 'expense' && e.date.startsWith(ym));
  const byCat: Record<string, number> = {};
  let total = 0;
  for (const e of mine) {
    const s = toHome(owedShares(e)[meId] ?? 0, e.rate);
    if (!s) continue;
    byCat[e.category] = (byCat[e.category] ?? 0) + s;
    total += s;
  }
  const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  const personalOnly = mine.filter((e) => Object.keys(owedShares(e)).every((p) => p === meId));
  return (
    <>
      <div className="hero single"><div><small>Your share this month</small><b>{money(total, settings.homeCurrency)}</b></div></div>
      <div className="card pad">
        {cats.map(([c, v]) => (
          <div key={c} className="bar">
            <span>{catEmoji(c)} {c}</span><span>{money(v, settings.homeCurrency)}</span>
            <i style={{ width: `${(v / (cats[0]?.[1] || 1)) * 100}%` }} />
          </div>
        ))}
        {!cats.length && <span className="muted">Nothing spent this month yet.</span>}
      </div>
      <button className="btn ghost wide" onClick={() => go('/insights')}>See monthly charts →</button>
      <h2>Personal-only expenses ({personalOnly.length})</h2>
      <div className="card list">
        {personalOnly.slice(0, 20).map((e) => <ExpenseRow key={e.id} e={e} />)}
        {!personalOnly.length && <div className="pad muted">Add an expense and split it with only {personName(meId).toLowerCase()} to track personal spending.</div>}
      </div>
    </>
  );
}
