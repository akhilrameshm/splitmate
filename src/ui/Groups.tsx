import { useState } from 'react';
import type { Group } from '../types';
import { list, personName, put, remove, useStore } from '../store';
import { money, netBalances, owedShares, pairTransfers, simplify, toCents, toHome, uid } from '../logic';
import { Amount, Avatar, Empty, Header, PeoplePicker, back, go, toast } from './common';
import { ExpenseRow } from './Activity';
import { download, expensesCsv, printReport, shareText } from '../export';

export function Groups() {
  const { settings } = useStore();
  const groups = list('groups');
  return (
    <>
      <Header title="Groups" right={<button className="btn small" onClick={() => go('/group-edit')}>+ New</button>} />
      {!groups.length && <Empty icon="👥">Make a group for home, a trip, or flatmates.<br /><button className="btn" onClick={() => go('/group-edit')}>Create a group</button></Empty>}
      <div className="card list">
        {groups.map((g) => {
          const exp = list('expenses').filter((e) => e.groupId === g.id);
          const bal = netBalances(exp)[settings.meId!] ?? 0;
          return (
            <button key={g.id} className="row" onClick={() => go(`/group/${g.id}`)}>
              <span className="cat">{g.emoji ?? '👥'}</span>
              <div className="grow"><b>{g.name}</b><small>{g.memberIds.length} people{g.trip ? ' · trip' : ''}</small></div>
              <div className="amt">{Math.abs(bal) < 1 ? <small className="muted">settled up</small> : <><small className={bal > 0 ? 'pos' : 'neg'}>{bal > 0 ? 'you are owed' : 'you owe'}</small><Amount cents={bal} /></>}</div>
            </button>
          );
        })}
      </div>
    </>
  );
}

export function GroupView({ id }: { id: string }) {
  const { data, settings } = useStore();
  const g = data.groups[id];
  const [tab, setTab] = useState<'expenses' | 'balances' | 'totals'>('expenses');
  if (!g || g.deleted) return <><Header title="Group" onBack={() => go('/groups')} /><Empty icon="🤷">This group was deleted.</Empty></>;
  const meId = settings.meId!;
  const home = settings.homeCurrency;
  const exp = list('expenses').filter((e) => e.groupId === id).sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt - a.updatedAt);
  const net = netBalances(exp);
  const plan = g.simplify ? simplify(net) : pairTransfers(exp, g.memberIds);
  const spend = exp.filter((e) => e.kind === 'expense');
  const total = spend.reduce((s, e) => s + toHome(e.amount, e.rate), 0);
  const myShare = spend.reduce((s, e) => s + toHome(owedShares(e)[meId] ?? 0, e.rate), 0);
  const days = g.trip?.start ? Math.max(1, Math.round((Math.min(Date.now(), g.trip.end ? +new Date(g.trip.end) : Date.now()) - +new Date(g.trip.start)) / 86400000) + 1) : 0;

  async function remind() {
    const lines = plan.map((t) => {
      const to = data.people[t.to];
      return `• ${personName(t.from)} → ${personName(t.to)}: ${money(t.amount, home)}${to?.payId ? ` (PayID ${to.payId})` : ''}`;
    });
    const r = await shareText(`${g.name} – how to settle up:\n${lines.join('\n')}\n\nSent from SplitMate`);
    if (r === 'copied') toast('Copied to clipboard');
  }

  return (
    <>
      <Header title={`${g.emoji ?? '👥'} ${g.name}`} onBack={() => go('/groups')} right={<button className="icon" onClick={() => go(`/group-edit/${id}`)}>⚙︎</button>} />
      <div className="hero">
        <div><small>Your balance</small><b className={net[meId] > 0 ? 'pos' : net[meId] < 0 ? 'neg' : ''}>{money(net[meId] ?? 0, home)}</b></div>
        <div><small>Group spend</small><b>{money(total, home)}</b></div>
      </div>
      {g.trip?.budget ? (
        <div className="card pad">
          <div className="bar"><span>Trip budget</span><span>{money(total, home)} of {money(g.trip.budget, home)}</span><i className={total > g.trip.budget ? 'over' : ''} style={{ width: `${Math.min(100, (total / g.trip.budget) * 100)}%` }} /></div>
          {days > 0 && <small className="muted">{days} day{days > 1 ? 's' : ''} · {money(Math.round(total / days), home)} per day · {money(Math.max(0, g.trip.budget - total), home)} left</small>}
        </div>
      ) : null}
      <div className="quick">
        <button onClick={() => go(`/add?group=${id}`)}>➕<span>Add</span></button>
        <button onClick={() => go(`/scan?group=${id}`)}>📷<span>Scan</span></button>
        <button onClick={() => go(`/import?group=${id}`)}>📊<span>Import</span></button>
        <button onClick={() => go(`/settle?group=${id}`)}>💸<span>Settle</span></button>
      </div>
      <div className="seg">
        {(['expenses', 'balances', 'totals'] as const).map((t) => <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t[0].toUpperCase() + t.slice(1)}</button>)}
      </div>
      {tab === 'expenses' && (
        <div className="card list">
          {exp.map((e) => <ExpenseRow key={e.id} e={e} />)}
          {!exp.length && <div className="pad muted">No expenses yet.</div>}
        </div>
      )}
      {tab === 'balances' && (
        <>
          <div className="card list">
            {g.memberIds.map((p) => (
              <div key={p} className="row"><Avatar id={p} /><div className="grow"><b>{personName(p)}</b><small>{Math.abs(net[p] ?? 0) < 1 ? 'settled up' : (net[p] ?? 0) > 0 ? 'gets back' : 'owes'}</small></div><Amount cents={net[p] ?? 0} /></div>
            ))}
          </div>
          <h2>{g.simplify ? 'Fewest payments to settle' : 'Payments to settle'}</h2>
          <div className="card list">
            {plan.map((t, i) => (
              <div className="row" key={i}>
                <div className="grow"><b>{personName(t.from)} → {personName(t.to)}</b><small>{data.people[t.to]?.payId ? `PayID: ${data.people[t.to].payId}` : ''}</small></div>
                <b>{money(t.amount, home)}</b>
                <button className="btn small" onClick={() => go(`/settle?group=${id}&from=${t.from}&to=${t.to}&amount=${t.amount}`)}>Record</button>
              </div>
            ))}
            {!plan.length && <div className="pad muted">Everyone is settled up 🎉</div>}
          </div>
          {plan.length > 0 && <button className="btn ghost wide" onClick={remind}>📣 Send reminder</button>}
        </>
      )}
      {tab === 'totals' && (
        <div className="card pad">
          <p>Total group spending: <b>{money(total, home)}</b></p>
          <p>Your share: <b>{money(myShare, home)}</b></p>
          {g.memberIds.map((p) => {
            const paid = spend.reduce((s, e) => s + toHome(e.paidBy[p] ?? 0, e.rate), 0);
            const share = spend.reduce((s, e) => s + toHome(owedShares(e)[p] ?? 0, e.rate), 0);
            return <p key={p}>{personName(p)}: paid {money(paid, home)}, share {money(share, home)}</p>;
          })}
          <div className="two">
            <button className="btn ghost" onClick={() => download(`${g.name}.csv`, expensesCsv(exp))}>⬇︎ CSV</button>
            <button className="btn ghost" onClick={() => printReport(g.name, exp, [['Total spend', money(total, home)], ['Your share', money(myShare, home)], ['Your balance', money(net[meId] ?? 0, home)]])}>🖨 PDF</button>
          </div>
        </div>
      )}
    </>
  );
}

export function GroupEdit({ id }: { id?: string }) {
  const { data, settings } = useStore();
  const ex = id ? data.groups[id] : undefined;
  const [g, setG] = useState<Group>(ex ?? { id: uid(), updatedAt: 0, name: '', emoji: '🏠', memberIds: [settings.meId!], simplify: true });
  const [budget, setBudget] = useState(g.trip?.budget ? (g.trip.budget / 100).toFixed(0) : '');
  const isTrip = !!g.trip;
  const save = () => {
    if (!g.name.trim()) return toast('Give the group a name');
    if (!g.memberIds.includes(settings.meId!)) g.memberIds = [settings.meId!, ...g.memberIds];
    const rec = { ...g, trip: isTrip ? { ...g.trip, budget: budget ? toCents(budget) : undefined } : undefined };
    put('groups', rec);
    go(`/group/${rec.id}`);
  };
  return (
    <>
      <Header title={ex ? 'Edit group' : 'New group'} onBack={() => back()} right={<button className="btn small" onClick={save}>Save</button>} />
      <div className="form">
        <div className="two">
          <label>Icon<select value={g.emoji} onChange={(e) => setG({ ...g, emoji: e.target.value })}>{['🏠', '❤️', '✈️', '🏖️', '🍻', '🚗', '🎉', '⛺', '🏢', '👥'].map((x) => <option key={x}>{x}</option>)}</select></label>
          <label className="grow">Name<input value={g.name} placeholder="e.g. Home, Bali trip" onChange={(e) => setG({ ...g, name: e.target.value })} /></label>
        </div>
        <fieldset><legend>Members <button className="link" type="button" onClick={() => go('/people')}>add people</button></legend>
          <PeoplePicker value={g.memberIds} onChange={(v) => setG({ ...g, memberIds: v })} />
        </fieldset>
        <label className="check"><input type="checkbox" checked={g.simplify} onChange={(e) => setG({ ...g, simplify: e.target.checked })} /> Simplify debts (fewest payments)</label>
        <label className="check"><input type="checkbox" checked={isTrip} onChange={(e) => setG({ ...g, trip: e.target.checked ? {} : undefined })} /> Trip mode (budget and daily spend)</label>
        {isTrip && (
          <>
            <label>Budget ({settings.homeCurrency})<input inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value)} /></label>
            <div className="two">
              <label className="grow">Start<input type="date" value={g.trip?.start ?? ''} onChange={(e) => setG({ ...g, trip: { ...g.trip, start: e.target.value } })} /></label>
              <label className="grow">End<input type="date" value={g.trip?.end ?? ''} onChange={(e) => setG({ ...g, trip: { ...g.trip, end: e.target.value } })} /></label>
            </div>
          </>
        )}
        <button className="btn wide" onClick={save}>Save</button>
        {ex && <button className="btn danger wide" onClick={() => { if (confirm('Delete this group? Its expenses stay in Activity.')) { remove('groups', ex.id); go('/groups'); } }}>Delete group</button>}
      </div>
    </>
  );
}

