import { useState } from 'react';
import type { Expense } from '../types';
import { getData, getSettings, list } from '../store';
import { guessCategory, matchRule, money, today } from '../logic';
import { receiptThumb, scanBill, type ParsedBill } from '../ocr';
import { Header, back, go } from './common';
import { setDraft } from './ExpenseForm';

export function Scan({ query }: { query: URLSearchParams }) {
  const [progress, setProgress] = useState<number | null>(null);
  const [bill, setBill] = useState<ParsedBill | null>(null);
  const [thumb, setThumb] = useState<string>('');
  const [err, setErr] = useState('');
  const [showText, setShowText] = useState(false);
  const groupId = query.get('group');

  async function onFile(f?: File) {
    if (!f) return;
    setErr(''); setBill(null); setProgress(0);
    try {
      setThumb(await receiptThumb(f));
      setBill(await scanBill(f, setProgress));
    } catch (e) {
      setErr('Could not read that photo. ' + ((e as Error).message || ''));
    } finally { setProgress(null); }
  }

  function proceed(byItems: boolean) {
    if (!bill) return;
    const meId = getSettings().meId!;
    const itemsTotal = bill.items.reduce((s, i) => s + i.amount, 0) + bill.extras.reduce((s, i) => s + i.amount, 0);
    const total = bill.total ?? itemsTotal;
    const desc = bill.merchant.slice(0, 40);
    const rule = matchRule(desc, list('rules'));
    const members = groupId ? getData().groups[groupId]?.memberIds ?? [meId] : rule?.splitWith ? [meId, ...rule.splitWith] : list('people').map((p) => p.id);
    const draft: Partial<Expense> = {
      description: desc, amount: total, date: bill.date && bill.date <= today() ? bill.date : today(),
      category: rule?.category || guessCategory(bill.merchant + ' ' + bill.text.slice(0, 300)),
      groupId: groupId ?? (rule?.groupId || null), receipt: thumb, paidBy: { [meId]: total },
      split: Object.fromEntries(members.map((m) => [m, 1])),
      splitType: byItems ? 'items' : 'equal',
      items: byItems ? bill.items.map((i) => ({ ...i, personIds: [] })) : undefined,
    };
    setDraft(draft);
    go('/add?draft=1');
  }

  const home = getSettings().homeCurrency;
  return (
    <>
      <Header title="Scan a bill" onBack={() => back()} />
      <div className="form">
        <p className="muted">Take a clear, flat photo of the receipt. Reading happens on your device, so nothing is uploaded.</p>
        <div className="two">
          <label className="btn wide">📷 Take photo<input type="file" accept="image/*" capture="environment" hidden onChange={(e) => onFile(e.target.files?.[0])} /></label>
          <label className="btn ghost wide">🖼 Choose image<input type="file" accept="image/*" hidden onChange={(e) => onFile(e.target.files?.[0])} /></label>
        </div>
        {progress !== null && <div className="progress"><i style={{ width: `${Math.round(progress * 100)}%` }} /><span>Reading bill… {Math.round(progress * 100)}%</span></div>}
        {err && <div className="err">{err}</div>}
        {bill && (
          <>
            <div className="card pad">
              {thumb && <img className="thumb" src={thumb} alt="" />}
              <p><b>{bill.merchant || 'Unknown shop'}</b>{bill.date && <> · {bill.date}</>}</p>
              <p>Total found: <b>{bill.total !== null ? money(bill.total, home) : 'not found'}</b></p>
              <div className="items-ro">
                {bill.items.map((i, n) => <div key={n}><span>{i.name}</span><span>{money(i.amount, home)}</span></div>)}
                {bill.extras.map((i, n) => <div key={'x' + n} className="muted"><span>{i.name}</span><span>{money(i.amount, home)}</span></div>)}
              </div>
              {!bill.items.length && <p className="muted">No line items found. You can still split the total, or add items by hand.</p>}
              <button className="link" onClick={() => setShowText(!showText)}>{showText ? 'Hide' : 'Show'} raw text</button>
              {showText && <pre className="raw">{bill.text}</pre>}
            </div>
            <button className="btn wide" onClick={() => proceed(true)}>Split by items (assign each item)</button>
            <button className="btn ghost wide" onClick={() => proceed(false)}>Split the total equally</button>
            <small className="muted">You can fix any amount on the next screen.</small>
          </>
        )}
      </div>
    </>
  );
}
