import { useMemo, useState } from 'react';
import type { Expense } from '../types';
import { getData, list, personName, put, setSettings, useStore } from '../store';
import { CATEGORIES, catEmoji, fmtDate, guessCategory, matchRule, money, normKey, uid } from '../logic';
import { extract, guessMapping, readStatement, type Mapping, type Sheet } from '../excel';
import { Header, PeoplePicker, back, go, toast } from './common';

export function Import({ query }: { query: URLSearchParams }) {
  const { settings } = useStore();
  const meId = settings.meId!;
  const home = settings.homeCurrency;
  const [sheets, setSheets] = useState<Sheet[]>([]);
  const [sheetIx, setSheetIx] = useState(0);
  const [map, setMap] = useState<Mapping | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [fileName, setFileName] = useState('');
  const defaultWith = settings.lastImportSplitWith?.filter((p) => getData().people[p] && !getData().people[p].deleted)
    ?? list('people').filter((p) => p.id !== meId).slice(0, 1).map((p) => p.id);
  const [splitWith, setSplitWith] = useState<string[]>(defaultWith);
  const [groupId, setGroupId] = useState<string | null>(query.get('group') ?? settings.lastImportGroupId ?? null);
  const [colors, setColors] = useState<Set<string> | null>(null);
  const [personalToo, setPersonalToo] = useState(false);
  const [picked, setPicked] = useState<Record<number, boolean>>({});
  const [cats, setCats] = useState<Record<number, string>>({});

  async function onFile(f?: File) {
    if (!f) return;
    setErr(''); setBusy(true); setFileName(f.name);
    try {
      const s = await readStatement(f);
      if (!s.length) throw new Error('That file looks empty.');
      setSheets(s); setSheetIx(0); setMap(guessMapping(s[0].rows)); setPicked({}); setColors(null); setCats({});
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  const sheet = sheets[sheetIx];
  const txns = useMemo(() => (sheet && map ? extract(sheet.rows, map) : []), [sheet, map]);
  const allColors = useMemo(() => [...new Set(txns.map((t) => t.highlight).filter(Boolean) as string[])], [txns]);
  const activeColors = colors ?? new Set(allColors);
  const existingKeys = useMemo(() => new Set(list('expenses').map((e) => e.importKey).filter(Boolean)), [txns]); // eslint-disable-line react-hooks/exhaustive-deps
  const rules = list('rules');

  const rows = txns.map((t) => {
    const key = normKey(t.date!, t.amount!, t.desc);
    const dup = existingKeys.has(key);
    const shared = !!t.highlight && activeColors.has(t.highlight);
    const rule = matchRule(t.desc, rules);
    const defaultOn = !dup && (shared || personalToo);
    const on = picked[t.row] ?? defaultOn;
    const category = cats[t.row] ?? rule?.category ?? guessCategory(t.desc);
    return { ...t, key, dup, shared, rule, on, category };
  });
  const chosen = rows.filter((r) => r.on);
  const sharedCount = chosen.filter((r) => r.shared || (r.rule?.splitWith?.length ?? 0) > 0).length;
  const total = chosen.reduce((s, r) => s + r.amount!, 0);

  function doImport() {
    if (!chosen.length) return toast('Nothing selected');
    if (chosen.some((r) => r.shared) && !splitWith.length) return toast('Pick who to split highlighted rows with');
    for (const r of chosen) {
      // highlighted rows -> split with chosen people; a merchant rule can override; others -> personal
      const others = r.shared ? splitWith : r.rule?.splitWith ?? [];
      const ids = [meId, ...others.filter((x) => x !== meId)];
      const e: Expense = {
        id: uid(), updatedAt: 0, kind: 'expense', groupId: r.shared ? groupId : r.rule?.groupId ?? null,
        description: r.desc.replace(/\s{2,}/g, ' ').slice(0, 80), amount: r.amount!, currency: home, rate: 1,
        date: r.date!, category: r.category, paidBy: { [meId]: r.amount! }, splitType: 'equal',
        split: Object.fromEntries(ids.map((i) => [i, 1])), importKey: r.key, notes: `Imported from ${fileName}`, createdBy: meId,
      };
      put('expenses', e);
    }
    setSettings({ lastImportSplitWith: splitWith, lastImportGroupId: groupId });
    toast(`Imported ${chosen.length} expenses`);
    go(groupId ? `/group/${groupId}` : '/activity');
  }

  const cols = sheet ? Math.max(...sheet.rows.slice(0, 30).map((r) => r.cells.length)) : 0;
  const header = sheet && map && map.headerRow >= 0 ? sheet.rows[map.headerRow].text : [];
  const colOpts = Array.from({ length: cols }, (_, i) => <option key={i} value={i}>{header[i] || `Column ${String.fromCharCode(65 + i)}`}</option>);
  const sel = (k: keyof Mapping, label: string) => (
    <label>{label}<select value={map![k]} onChange={(e) => { setMap({ ...map!, [k]: +e.target.value }); setPicked({}); }}><option value={-1}>—</option>{colOpts}</select></label>
  );

  return (
    <>
      <Header title="Import statement" onBack={() => back()} />
      <div className="form">
        {!sheet && (
          <>
            <p>Upload your credit card statement as <b>.xlsx</b> (or .csv). Rows you <b>highlighted</b> in Excel become expenses split with the people you pick, using the dates from the sheet. Everything else is skipped unless you tick it.</p>
            <label className="btn wide">📊 Choose Excel file<input type="file" accept=".xlsx,.csv,.xls" hidden onChange={(e) => onFile(e.target.files?.[0])} /></label>
            {busy && <p className="muted">Reading…</p>}
          </>
        )}
        {err && <div className="err">{err}</div>}
        {sheet && map && (
          <>
            <div className="row"><b className="grow">{fileName}</b><button className="link" onClick={() => setSheets([])}>Change file</button></div>
            {sheets.length > 1 && <label>Sheet<select value={sheetIx} onChange={(e) => { const i = +e.target.value; setSheetIx(i); setMap(guessMapping(sheets[i].rows)); setPicked({}); }}>{sheets.map((s, i) => <option key={i} value={i}>{s.name}</option>)}</select></label>}
            <details className="card pad" open={!txns.length}>
              <summary>Columns {txns.length ? `(found ${txns.length} transactions)` : '— please check'}</summary>
              <div className="grid3">{sel('date', 'Date')}{sel('desc', 'Description')}{sel('amount', 'Amount')}{sel('debit', 'Debit')}{sel('credit', 'Credit')}
                <label>Header row<select value={map.headerRow} onChange={(e) => setMap({ ...map, headerRow: +e.target.value })}><option value={-1}>None</option>{sheet.rows.slice(0, 20).map((r, i) => <option key={i} value={i}>{i + 1}: {r.text.filter(Boolean).slice(0, 3).join(' | ').slice(0, 30)}</option>)}</select></label>
              </div>
            </details>

            <fieldset>
              <legend>Split highlighted rows with</legend>
              <PeoplePicker ids={list('people').map((p) => p.id).filter((p) => p !== meId)} value={splitWith} onChange={setSplitWith} />
              <small className="muted">Split equally, paid by you. Change single items later if needed.</small>
              <label>Put them in group
                <select value={groupId ?? ''} onChange={(e) => setGroupId(e.target.value || null)}>
                  <option value="">No group</option>
                  {list('groups').map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                </select>
              </label>
            </fieldset>

            {allColors.length > 0 ? (
              <div className="row wrap"><small>Highlight colours that mean "split":</small>
                {allColors.map((c) => (
                  <button key={c} className={`swatch ${activeColors.has(c) ? 'on' : ''}`} style={{ background: c }}
                    onClick={() => { const n = new Set(activeColors); if (n.has(c)) n.delete(c); else n.add(c); setColors(n); setPicked({}); }} />
                ))}
              </div>
            ) : txns.length > 0 && <div className="warn">No highlighted rows found{fileName.endsWith('.csv') ? ' (CSV files cannot hold colours)' : ''}. Tick the rows you want to split below.</div>}
            <label className="check"><input type="checkbox" checked={personalToo} onChange={(e) => { setPersonalToo(e.target.checked); setPicked({}); }} /> Also import the other rows as my personal expenses</label>

            <div className="txns">
              {rows.map((r) => (
                <div key={r.row} className={`txn ${r.on ? 'on' : ''} ${r.dup ? 'dup' : ''}`}>
                  <input type="checkbox" checked={r.on} onChange={(e) => setPicked({ ...picked, [r.row]: e.target.checked })} />
                  <span className="hl" style={{ background: r.highlight ?? 'transparent' }} />
                  <div className="grow">
                    <b>{r.desc || '(no description)'}</b>
                    <small>{fmtDate(r.date!)} · {r.dup ? 'already imported' : r.on ? (r.shared ? `split with ${splitWith.map(personName).join(', ') || '…'}` : r.rule?.splitWith?.length ? `rule: split with ${r.rule.splitWith.map(personName).join(', ')}` : 'personal') : 'skipped'}</small>
                  </div>
                  <select className="catsel" value={r.category} onChange={(e) => setCats({ ...cats, [r.row]: e.target.value })}>
                    {Object.keys(CATEGORIES).map((c) => <option key={c} value={c}>{catEmoji(c)}</option>)}
                  </select>
                  <span className={r.amount! < 0 ? 'pos' : ''}>{money(r.amount!, home)}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
      {sheet && (
        <div className="sticky-cta">
          <div><b>{chosen.length}</b> selected · {sharedCount} shared · {money(total, home)}</div>
          <button className="btn" disabled={!chosen.length} onClick={doImport}>Import all</button>
        </div>
      )}
    </>
  );
}
