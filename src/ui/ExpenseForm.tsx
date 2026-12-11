import { useEffect, useMemo, useState } from 'react';
import type { BillItem, Expense, Recurring, SplitType } from '../types';
import { getData, getSettings, list, personName, put, remove, useStore } from '../store';
import { CATEGORIES, addInterval, guessCategory, matchRule, money, owedShares, toCents, today, uid } from '../logic';
import { receiptThumb } from '../ocr';
import { Header, PeoplePicker, back, go, toast } from './common';

export const CURRENCIES = ['AUD', 'USD', 'EUR', 'GBP', 'INR', 'NZD', 'SGD', 'JPY', 'THB', 'IDR', 'MYR', 'CAD', 'AED', 'HKD', 'CNY', 'VND', 'PHP', 'LKR', 'KRW', 'CHF', 'FJD'];

export async function fetchRate(from: string, to: string): Promise<number | null> {
  if (from === to) return 1;
  for (const base of ['https://api.frankfurter.dev/v1', 'https://api.frankfurter.app']) {
    try {
      const r = await fetch(`${base}/latest?base=${from}&symbols=${to}`);
      if (r.ok) { const j = await r.json(); if (j.rates?.[to]) return j.rates[to]; }
    } catch { /* try next */ }
  }
  return null;
}

const DRAFT_KEY = 'splitmate.draft';
export function setDraft(e: Partial<Expense>) { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(e)); }

const FREQS = ['', 'weekly', 'fortnightly', 'monthly', 'yearly'] as const;
const fmt = (c: number) => (c / 100).toFixed(2);

export function ExpenseForm({ id, query }: { id?: string; query: URLSearchParams }) {
  const { data } = useStore();
  const settings = getSettings();
  const meId = settings.meId!;
  const existing = id ? data.expenses[id] : undefined;

  const initial = useMemo<Expense>(() => {
    if (existing) return existing;
    let draft: Partial<Expense> = {};
    if (query.get('draft')) { try { draft = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || '{}'); } catch { /* none */ } }
    const groupId = query.get('group') || draft.groupId || null;
    const friend = query.get('friend');
    const members = groupId ? data.groups[groupId]?.memberIds ?? [meId] : friend ? [meId, friend] : [meId];
    return {
      id: uid(), updatedAt: 0, kind: 'expense', groupId, description: '', amount: 0, currency: settings.homeCurrency, rate: 1,
      date: today(), category: 'General', paidBy: { [meId]: 0 }, splitType: 'equal',
      split: Object.fromEntries(members.map((m) => [m, 1])), createdBy: meId, ...draft,
    } as Expense;
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const [e, setE] = useState<Expense>(initial);
  const [amountText, setAmountText] = useState(initial.amount ? fmt(initial.amount) : '');
  const [multiPay, setMultiPay] = useState(Object.keys(initial.paidBy).length > 1);
  const [catTouched, setCatTouched] = useState(!!existing || initial.category !== 'General');
  const [repeat, setRepeat] = useState<(typeof FREQS)[number]>('');
  const [rateText, setRateText] = useState(String(initial.rate));
  const [inputs, setInputs] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(initial.split).map(([k, v]) => [k, initial.splitType === 'exact' ? fmt(v) : String(v)])));
  const [payInputs, setPayInputs] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(initial.paidBy).map(([k, v]) => [k, fmt(v)])));

  const group = e.groupId ? data.groups[e.groupId] : null;
  const pool = group ? group.memberIds : list('people').map((p) => p.id);
  const participants = Object.keys(e.split).filter((k) => e.split[k] > 0 || e.splitType !== 'equal');
  const amount = toCents(amountText);
  const set = (p: Partial<Expense>) => setE((x) => ({ ...x, ...p }));

  // currency conversion
  useEffect(() => {
    if (e.currency === settings.homeCurrency) { set({ rate: 1 }); setRateText('1'); return; }
    if (existing && existing.currency === e.currency) return;
    fetchRate(e.currency, settings.homeCurrency).then((r) => { if (r) { set({ rate: r }); setRateText(r.toFixed(4)); } });
  }, [e.currency]); // eslint-disable-line react-hooks/exhaustive-deps

  function onDesc(desc: string) {
    const patch: Partial<Expense> = { description: desc };
    const rule = matchRule(desc, list('rules'));
    if (!catTouched) patch.category = rule?.category || guessCategory(desc);
    if (rule?.splitWith && !existing && !query.get('group') && !query.get('friend')) {
      const ids = [meId, ...rule.splitWith];
      patch.split = Object.fromEntries(ids.map((i) => [i, 1]));
      patch.splitType = 'equal';
      if (rule.groupId !== undefined) patch.groupId = rule.groupId;
    }
    set(patch);
  }

  function setParticipants(ids: string[]) {
    const s: Record<string, number> = {};
    ids.forEach((i) => (s[i] = e.splitType === 'equal' ? 1 : e.split[i] ?? (e.splitType === 'shares' ? 1 : 0)));
    set({ split: s });
    if (e.splitType === 'shares') setInputs((x) => Object.fromEntries(ids.map((i) => [i, x[i] ?? '1'])));
  }

  function setType(t: SplitType) {
    const ids = participants.length ? participants : [meId];
    let s: Record<string, number> = {};
    let inp: Record<string, string> = {};
    if (t === 'equal' || t === 'items') { s = Object.fromEntries(ids.map((i) => [i, 1])); }
    if (t === 'shares') { s = Object.fromEntries(ids.map((i) => [i, 1])); inp = Object.fromEntries(ids.map((i) => [i, '1'])); }
    if (t === 'percent') {
      const each = Math.floor((100 / ids.length) * 100) / 100;
      ids.forEach((i, n) => { const v = n === 0 ? +(100 - each * (ids.length - 1)).toFixed(2) : each; s[i] = v; inp[i] = String(v); });
    }
    if (t === 'exact') {
      const shares = owedShares({ amount, splitType: 'equal', split: Object.fromEntries(ids.map((i) => [i, 1])) });
      s = shares; inp = Object.fromEntries(ids.map((i) => [i, fmt(shares[i] ?? 0)]));
    }
    set({ splitType: t, split: s, items: t === 'items' ? e.items ?? [] : e.items });
    setInputs(inp);
  }

  function setInput(pid: string, v: string) {
    setInputs((x) => ({ ...x, [pid]: v }));
    const n = e.splitType === 'exact' ? toCents(v) : parseFloat(v) || 0;
    set({ split: { ...e.split, [pid]: n } });
  }

  // validation
  const splitSum = Object.values(e.split).reduce((s, v) => s + v, 0);
  const paidBy = multiPay ? Object.fromEntries(Object.entries(payInputs).map(([k, v]) => [k, toCents(v)]).filter(([, v]) => (v as number) > 0)) : { [Object.keys(e.paidBy)[0] ?? meId]: amount };
  const paidSum = Object.values(paidBy).reduce((s: number, v) => s + (v as number), 0);
  let error = '';
  if (!amount) error = 'Enter an amount';
  else if (!participants.length) error = 'Pick who this is split between';
  else if (e.splitType === 'exact' && splitSum !== amount) error = `Amounts add up to ${money(splitSum, e.currency)}, ${money(amount - splitSum, e.currency)} ${splitSum < amount ? 'left' : 'too much'}`;
  else if (e.splitType === 'percent' && Math.abs(splitSum - 100) > 0.01) error = `Percentages add up to ${splitSum.toFixed(2)}%`;
  else if (e.splitType === 'shares' && splitSum <= 0) error = 'Shares must be more than 0';
  else if (multiPay && paidSum !== amount) error = `Payments add up to ${money(paidSum, e.currency)}, not ${money(amount, e.currency)}`;

  const preview = !error ? owedShares({ ...e, amount }) : {};

  function save() {
    if (error) return toast(error);
    const rec: Expense = { ...e, amount, paidBy: paidBy as Record<string, number>, rate: parseFloat(rateText) || 1, description: e.description.trim() || e.category };
    if (rec.splitType === 'equal') rec.split = Object.fromEntries(participants.map((p) => [p, 1]));
    if (repeat) {
      const { id: _i, updatedAt: _u, date: _d, deleted: _x, recurringId: _r, ...template } = rec;
      const r: Recurring = { id: uid(), updatedAt: 0, frequency: repeat, nextDate: addInterval(rec.date, repeat), active: true, template };
      put('recurring', r);
      rec.recurringId = r.id;
    }
    put('expenses', rec);
    sessionStorage.removeItem(DRAFT_KEY);
    toast(existing ? 'Saved' : 'Expense added');
    if (existing) back(); else go(rec.groupId ? `/group/${rec.groupId}` : '/');
  }

  async function onReceipt(f?: File) {
    if (!f) return;
    set({ receipt: await receiptThumb(f) });
  }

  return (
    <>
      <Header title={existing ? 'Edit expense' : 'Add expense'} onBack={() => back()} right={<button className="btn small" onClick={save}>Save</button>} />
      <div className="form">
        <label>Group
          <select value={e.groupId ?? ''} onChange={(ev) => {
            const g = ev.target.value || null;
            const ids = g ? data.groups[g].memberIds : [meId];
            set({ groupId: g, split: Object.fromEntries(ids.map((i) => [i, 1])), splitType: 'equal' });
          }}>
            <option value="">No group (friends)</option>
            {list('groups').map((g) => <option key={g.id} value={g.id}>{g.emoji ?? '👥'} {g.name}</option>)}
          </select>
        </label>
        <label>Description<input autoFocus={!existing} value={e.description} placeholder="e.g. Woolworths, dinner, Uber" onChange={(ev) => onDesc(ev.target.value)} /></label>
        <div className="two">
          <label className="grow">Amount<input inputMode="decimal" value={amountText} placeholder="0.00" onChange={(ev) => setAmountText(ev.target.value)} /></label>
          <label>Currency<select value={e.currency} onChange={(ev) => set({ currency: ev.target.value })}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select></label>
        </div>
        {e.currency !== settings.homeCurrency && (
          <label>Rate: 1 {e.currency} = ? {settings.homeCurrency}
            <input inputMode="decimal" value={rateText} onChange={(ev) => setRateText(ev.target.value)} />
            <small className="muted">≈ {money(Math.round(amount * (parseFloat(rateText) || 1)), settings.homeCurrency)}</small>
          </label>
        )}
        <div className="two">
          <label className="grow">Date<input type="date" value={e.date} onChange={(ev) => set({ date: ev.target.value })} /></label>
          <label className="grow">Category
            <select value={e.category} onChange={(ev) => { setCatTouched(true); set({ category: ev.target.value }); }}>
              {Object.entries(CATEGORIES).filter(([c]) => c !== 'Payment').map(([c, v]) => <option key={c} value={c}>{v.emoji} {c}</option>)}
            </select>
          </label>
        </div>

        <fieldset>
          <legend>Paid by <button type="button" className="link" onClick={() => { setMultiPay(!multiPay); setPayInputs({ [Object.keys(e.paidBy)[0] ?? meId]: amountText }); }}>{multiPay ? 'one person' : 'several people'}</button></legend>
          {!multiPay ? (
            <PeoplePicker ids={pool} multi={false} value={Object.keys(e.paidBy).slice(0, 1)} onChange={(v) => set({ paidBy: { [v[0]]: amount } })} />
          ) : pool.map((pid) => (
            <div className="pp" key={pid}><span>{personName(pid)}</span><input inputMode="decimal" placeholder="0.00" value={payInputs[pid] ?? ''} onChange={(ev) => setPayInputs((x) => ({ ...x, [pid]: ev.target.value }))} /></div>
          ))}
        </fieldset>

        <fieldset>
          <legend>Split</legend>
          <div className="seg small">
            {(['equal', 'exact', 'percent', 'shares', 'items'] as SplitType[]).map((t) => (
              <button type="button" key={t} className={e.splitType === t ? 'on' : ''} onClick={() => setType(t)}>
                {{ equal: '=', exact: '$', percent: '%', shares: 'Shares', items: 'Items' }[t]}
              </button>
            ))}
          </div>
          <PeoplePicker ids={pool} value={participants} onChange={setParticipants} />
          {(e.splitType === 'exact' || e.splitType === 'percent' || e.splitType === 'shares') && participants.map((pid) => (
            <div className="pp" key={pid}>
              <span>{personName(pid)}</span>
              <input inputMode="decimal" value={inputs[pid] ?? ''} onChange={(ev) => setInput(pid, ev.target.value)} />
              <small>{e.splitType === 'percent' ? '%' : e.splitType === 'shares' ? 'share' : e.currency}</small>
            </div>
          ))}
          {e.splitType === 'items' && <ItemsEditor items={e.items ?? []} pool={participants} onChange={(items) => set({ items })} total={amount} currency={e.currency} />}
          {!error && participants.length > 0 && (
            <div className="preview">{Object.entries(preview).map(([p, c]) => <span key={p}>{personName(p)} <b>{money(c, e.currency)}</b></span>)}</div>
          )}
          {error && amount > 0 && <div className="err">{error}</div>}
        </fieldset>

        <label>Notes<textarea rows={2} value={e.notes ?? ''} onChange={(ev) => set({ notes: ev.target.value })} /></label>
        <div className="receipt">
          {e.receipt ? (
            <><img src={e.receipt} alt="receipt" onClick={() => window.open(e.receipt)} /><button type="button" className="link" onClick={() => set({ receipt: undefined })}>Remove photo</button></>
          ) : (
            <label className="btn ghost">📎 Attach receipt photo<input type="file" accept="image/*" hidden onChange={(ev) => onReceipt(ev.target.files?.[0])} /></label>
          )}
        </div>
        {!existing && (
          <label>Repeat
            <select value={repeat} onChange={(ev) => setRepeat(ev.target.value as typeof repeat)}>
              {FREQS.map((f) => <option key={f} value={f}>{f ? f[0].toUpperCase() + f.slice(1) : 'Does not repeat'}</option>)}
            </select>
          </label>
        )}
        <button className="btn wide" onClick={save} disabled={!!error}>Save</button>
        {existing && <button className="btn danger wide" onClick={() => { if (confirm('Delete this expense?')) { remove('expenses', existing.id); back(); } }}>Delete</button>}
      </div>
    </>
  );
}

export function ItemsEditor({ items, pool, onChange, total, currency }: { items: BillItem[]; pool: string[]; onChange: (i: BillItem[]) => void; total: number; currency: string }) {
  const sum = items.reduce((s, i) => s + i.amount, 0);
  const upd = (n: number, p: Partial<BillItem>) => onChange(items.map((it, i) => (i === n ? { ...it, ...p } : it)));
  return (
    <div className="items">
      <small className="muted">Tap names to assign an item. No names = shared by everyone ticked above.</small>
      {items.map((it, n) => (
        <div className="item" key={n}>
          <div className="two">
            <input className="grow" value={it.name} onChange={(ev) => upd(n, { name: ev.target.value })} />
            <input className="amt-in" inputMode="decimal" defaultValue={fmt(it.amount)} onBlur={(ev) => upd(n, { amount: toCents(ev.target.value) })} />
            <button type="button" className="icon" onClick={() => onChange(items.filter((_, i) => i !== n))}>✕</button>
          </div>
          <div className="chips tiny">
            {pool.map((pid) => {
              const on = it.personIds.includes(pid);
              return <button type="button" key={pid} className={`chip ${on ? 'on' : ''}`} onClick={() => upd(n, { personIds: on ? it.personIds.filter((x) => x !== pid) : [...it.personIds, pid] })}>{personName(pid)}</button>;
            })}
          </div>
        </div>
      ))}
      <button type="button" className="link" onClick={() => onChange([...items, { name: 'Item', amount: 0, personIds: [] }])}>+ Add item</button>
      <small className="muted">Items {money(sum, currency)} of {money(total, currency)}{total - sum ? ` · ${money(total - sum, currency)} extra (fees, tips, rounding) shared in proportion` : ''}</small>
    </div>
  );
}

export function useGroupName(id: string | null) { return id ? getData().groups[id]?.name : null; }
