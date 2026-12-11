import { useState } from 'react';
import type { Expense, Person } from '../types';
import { list, personName, put, remove, useStore } from '../store';
import { money, pairwise, toCents, today, uid } from '../logic';
import { Avatar, Header, PeoplePicker, back, go, toast } from './common';
import { ExpenseRow } from './Activity';
import { shareText } from '../export';

export function FriendView({ id }: { id: string }) {
  const { data, settings } = useStore();
  const p = data.people[id];
  if (!p) return <Header title="Not found" onBack={() => back()} />;
  const meId = settings.meId!;
  const home = settings.homeCurrency;
  const shared = list('expenses').filter((e) => (id in e.paidBy || id in e.split) && (meId in e.paidBy || meId in e.split))
    .sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt - a.updatedAt);
  const bal = pairwise(list('expenses'))[meId]?.[id] ?? 0;
  const me = data.people[meId];

  async function remind() {
    const text = bal > 0
      ? `Hey ${p.name}, quick SplitMate reminder: you owe me ${money(bal, home)}.${me?.payId ? ` PayID: ${me.payId}` : ''}${me?.bank ? ` Bank: ${me.bank}` : ''} Thanks!`
      : `Hey ${p.name}, I owe you ${money(-bal, home)}. I'll settle up soon!`;
    if ((await shareText(text)) === 'copied') toast('Reminder copied – paste it in a message');
  }

  return (
    <>
      <Header title={p.name} onBack={() => back()} right={<button className="icon" onClick={() => go(`/person/${id}`)}>✎</button>} />
      <div className="hero single">
        <div><Avatar id={id} size={48} /><small>{Math.abs(bal) < 1 ? 'All settled up' : bal > 0 ? `${p.name} owes you` : `You owe ${p.name}`}</small><b className={bal > 0 ? 'pos' : bal < 0 ? 'neg' : ''}>{money(bal, home)}</b></div>
      </div>
      {p.payId && <div className="card pad row"><div className="grow"><small>PayID</small><b>{p.payId}</b></div><button className="btn small ghost" onClick={() => { navigator.clipboard.writeText(p.payId!); toast('PayID copied'); }}>Copy</button></div>}
      <div className="quick">
        <button onClick={() => go(`/add?friend=${id}`)}>➕<span>Add</span></button>
        <button onClick={() => go(`/settle?from=${bal < 0 ? meId : id}&to=${bal < 0 ? id : meId}&amount=${Math.abs(bal)}`)}>💸<span>Settle up</span></button>
        <button onClick={remind}>📣<span>Remind</span></button>
      </div>
      <h2>Shared expenses</h2>
      <div className="card list">
        {shared.map((e) => <ExpenseRow key={e.id} e={e} />)}
        {!shared.length && <div className="pad muted">Nothing shared yet.</div>}
      </div>
    </>
  );
}

export function Settle({ query }: { query: URLSearchParams }) {
  const { data, settings } = useStore();
  const meId = settings.meId!;
  const home = settings.homeCurrency;
  const groupId = query.get('group');
  const pool = groupId ? data.groups[groupId]?.memberIds ?? [] : list('people').map((x) => x.id);
  let from = query.get('from'), to = query.get('to'), amt = query.get('amount');
  if (!from || !to) {
    // suggest the biggest debt that involves me
    const pw = pairwise(list('expenses').filter((e) => !groupId || e.groupId === groupId))[meId] ?? {};
    const best = Object.entries(pw).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))[0];
    if (best && Math.abs(best[1]) >= 1) { from = best[1] < 0 ? meId : best[0]; to = best[1] < 0 ? best[0] : meId; amt = String(Math.abs(best[1])); }
  }
  const [f, setF] = useState(from ?? meId);
  const [t, setT] = useState(to ?? pool.find((x) => x !== meId) ?? '');
  const [amount, setAmount] = useState(amt ? (Number(amt) / 100).toFixed(2) : '');
  const [date, setDate] = useState(today());
  const payee = data.people[t];

  const save = () => {
    const c = toCents(amount);
    if (!c || !f || !t || f === t) return toast('Pick two different people and an amount');
    const e: Expense = { id: uid(), updatedAt: 0, kind: 'payment', groupId, description: 'Payment', amount: c, currency: home, rate: 1, date, category: 'Payment', paidBy: { [f]: c }, splitType: 'exact', split: { [t]: c }, createdBy: meId };
    put('expenses', e);
    toast('Payment recorded');
    back();
  };

  return (
    <>
      <Header title="Settle up" onBack={() => back()} />
      <div className="form">
        <fieldset><legend>Who paid</legend><PeoplePicker ids={pool} multi={false} value={[f]} onChange={(v) => setF(v[0])} /></fieldset>
        <fieldset><legend>Paid to</legend><PeoplePicker ids={pool} multi={false} value={[t]} onChange={(v) => setT(v[0])} /></fieldset>
        <label>Amount ({home})<input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
        <label>Date<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        {payee && (payee.payId || payee.bank) && (
          <div className="card pad">
            <small className="muted">Pay {personName(t)} with</small>
            {payee.payId && <div className="row"><span className="grow">PayID <b>{payee.payId}</b></span><button className="btn small ghost" onClick={() => { navigator.clipboard.writeText(payee.payId!); toast('Copied'); }}>Copy</button></div>}
            {payee.bank && <div className="row"><span className="grow">Bank <b>{payee.bank}</b></span><button className="btn small ghost" onClick={() => { navigator.clipboard.writeText(payee.bank!); toast('Copied'); }}>Copy</button></div>}
          </div>
        )}
        <button className="btn wide" onClick={save}>Record payment</button>
      </div>
    </>
  );
}

export function People() {
  const { settings } = useStore();
  const people = list('people');
  return (
    <>
      <Header title="People" onBack={() => back()} right={<button className="btn small" onClick={() => go('/person')}>+ Add</button>} />
      <div className="card list">
        {people.map((p) => (
          <button key={p.id} className="row" onClick={() => go(`/person/${p.id}`)}>
            <Avatar id={p.id} />
            <div className="grow"><b>{p.name}{p.id === settings.meId ? ' (you)' : ''}</b><small>{[p.email, p.payId && `PayID ${p.payId}`, p.userId && 'synced'].filter(Boolean).join(' · ')}</small></div>
          </button>
        ))}
      </div>
    </>
  );
}

export function PersonEdit({ id }: { id?: string }) {
  const { data, settings } = useStore();
  const ex = id ? data.people[id] : undefined;
  const [p, setP] = useState<Person>(ex ?? { id: uid(), updatedAt: 0, name: '' });
  const [groups, setGroups] = useState<string[]>([]);
  const save = () => {
    if (!p.name.trim()) return toast('Enter a name');
    put('people', { ...p, name: p.name.trim() });
    for (const gid of groups) { const g = data.groups[gid]; if (g && !g.memberIds.includes(p.id)) put('groups', { ...g, memberIds: [...g.memberIds, p.id] }); }
    back();
  };
  const inUse = ex && list('expenses').some((e) => ex.id in e.paidBy || ex.id in e.split);
  return (
    <>
      <Header title={ex ? 'Edit person' : 'Add person'} onBack={() => back()} right={<button className="btn small" onClick={save}>Save</button>} />
      <div className="form">
        <label>Name<input autoFocus value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} /></label>
        <label>Email (optional)<input type="email" value={p.email ?? ''} onChange={(e) => setP({ ...p, email: e.target.value })} /></label>
        <label>PayID (phone or email)<input value={p.payId ?? ''} onChange={(e) => setP({ ...p, payId: e.target.value })} placeholder="0400 000 000" /></label>
        <label>Bank details (optional)<input value={p.bank ?? ''} onChange={(e) => setP({ ...p, bank: e.target.value })} placeholder="BSB 062-000 Acc 1234 5678" /></label>
        {!ex && list('groups').length > 0 && <fieldset><legend>Add to groups</legend>
          <div className="chips">{list('groups').map((g) => <button type="button" key={g.id} className={`chip ${groups.includes(g.id) ? 'on' : ''}`} onClick={() => setGroups(groups.includes(g.id) ? groups.filter((x) => x !== g.id) : [...groups, g.id])}>{g.name}</button>)}</div>
        </fieldset>}
        <button className="btn wide" onClick={save}>Save</button>
        {ex && ex.id !== settings.meId && (
          <button className="btn danger wide" onClick={() => {
            if (inUse) return toast(`${ex.name} has expenses, so they can't be removed. Settle up first.`);
            if (confirm(`Remove ${ex.name}?`)) { remove('people', ex.id); back(); }
          }}>Remove</button>
        )}
      </div>
    </>
  );
}

