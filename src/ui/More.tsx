import { useEffect, useRef, useState } from 'react';
import type { Rule } from '../types';
import { getData, list, personName, put, remove, replaceAll, setSettings, useStore } from '../store';
import { CATEGORIES, catEmoji, fmtDate, money, uid } from '../logic';
import { Header, PeoplePicker, back, go, toast } from './common';
import { download, expensesCsv, printReport } from '../export';
import { createLedger, getCfg, getStatus, joinLedger, onStatus, saveCfg, signIn, signOut, signUp, syncNow } from '../sync';
import { CURRENCIES } from './ExpenseForm';

export function useSync() {
  const [, setN] = useState(0);
  useEffect(() => onStatus(() => setN((n) => n + 1)), []);
  return getStatus();
}

export function SyncBadge() {
  const s = useSync();
  const map: Record<string, [string, string]> = {
    off: ['○', 'This device only'], 'signed-out': ['⚠︎', 'Sign in to sync'], 'no-ledger': ['⚠︎', 'Set up sharing'],
    syncing: ['↻', 'Syncing…'], synced: ['✓', 'Synced'], offline: ['☁︎', 'Offline – will sync later'], error: ['⚠︎', 'Sync problem'],
  };
  const [icon, label] = map[s.status];
  return <button className={`sync ${s.status}`} onClick={() => go('/sync')} title={label}>{icon}</button>;
}

export function More() {
  const { settings } = useStore();
  const s = useSync();
  const home = settings.homeCurrency;
  const backup = () => download(`splitmate-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(getData()), 'application/json');
  const restore = async (f?: File) => {
    if (!f) return;
    try { const d = JSON.parse(await f.text()); if (!d.expenses) throw 0; if (confirm('Replace everything on this device with this backup?')) { replaceAll(d); toast('Restored'); } }
    catch { toast('That is not a SplitMate backup'); }
  };
  const all = list('expenses');
  return (
    <>
      <Header title="More" />
      <div className="card list">
        <button className="row" onClick={() => go('/sync')}><span className="cat">☁️</span><div className="grow"><b>Sync & sharing</b><small>{s.status === 'synced' ? `Synced · ${s.ledgerName ?? ''}` : s.status === 'off' ? 'Only on this device' : s.status}</small></div></button>
        <button className="row" onClick={() => go('/people')}><span className="cat">🧑‍🤝‍🧑</span><div className="grow"><b>People & PayIDs</b></div></button>
        <button className="row" onClick={() => go('/rules')}><span className="cat">🪄</span><div className="grow"><b>Merchant rules</b><small>e.g. Woolworths always 50/50 with your wife</small></div></button>
        <button className="row" onClick={() => go('/recurring')}><span className="cat">🔁</span><div className="grow"><b>Recurring expenses</b></div></button>
        <button className="row" onClick={() => go('/insights')}><span className="cat">📈</span><div className="grow"><b>Spending charts</b></div></button>
      </div>
      <h2>Export</h2>
      <div className="card list">
        <button className="row" onClick={() => download('splitmate-all.csv', expensesCsv(all))}><span className="cat">⬇︎</span><div className="grow"><b>Download CSV (opens in Excel)</b></div></button>
        <button className="row" onClick={() => printReport('SplitMate – all expenses', all.sort((a, b) => b.date.localeCompare(a.date)), [['Expenses', String(all.length)]])}><span className="cat">🖨</span><div className="grow"><b>PDF report</b><small>Choose “Save as PDF” in the print dialog</small></div></button>
        <button className="row" onClick={backup}><span className="cat">💾</span><div className="grow"><b>Backup file</b></div></button>
        <label className="row"><span className="cat">♻️</span><div className="grow"><b>Restore from backup</b></div><input type="file" accept=".json" hidden onChange={(e) => restore(e.target.files?.[0])} /></label>
      </div>
      <h2>Settings</h2>
      <div className="card pad form">
        <label>Home currency<select value={home} onChange={(e) => setSettings({ homeCurrency: e.target.value })}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select></label>
        <small className="muted">Balances are shown in this currency. Foreign expenses are converted at the rate saved on each expense.</small>
      </div>
      <h2>Install on your phone</h2>
      <div className="card pad small">
        <p><b>iPhone:</b> open this page in Safari → Share → <i>Add to Home Screen</i>.</p>
        <p><b>Android:</b> Chrome menu ⋮ → <i>Install app</i>.</p>
        <p><b>Laptop:</b> Chrome or Edge → install icon in the address bar.</p>
      </div>
      <p className="muted small center">SplitMate v0.1</p>
    </>
  );
}

export function SyncPage() {
  const s = useSync();
  const { data, settings } = useStore();
  const cfg = getCfg();
  const [url, setUrl] = useState(cfg?.url ?? '');
  const [key, setKey] = useState(cfg?.key ?? '');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState('Our expenses');
  const [busy, setBusy] = useState(false);
  const [authErr, setAuthErr] = useState('');
  const formRef = useRef<HTMLFormElement>(null);
  // Read straight from the form too, so browser/password-manager autofill that skips React events still works.
  async function auth(mode: 'in' | 'up') {
    const fd = formRef.current ? new FormData(formRef.current) : null;
    const em = String(fd?.get('email') || email).trim().toLowerCase();
    const pass = String(fd?.get('password') || pw);
    setEmail(em); setPw(pass);
    if (!em) return setAuthErr('Please type your email address.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return setAuthErr('That email address doesn’t look right.');
    if (!pass) return setAuthErr('Please type a password.');
    if (mode === 'up' && pass.length < 6) return setAuthErr('Passwords need at least 6 characters.');
    setAuthErr(''); setBusy(true);
    try {
      if (mode === 'in') await signIn(em, pass);
      else if ((await signUp(em, pass)) === 'check-email') toast('Check your email to confirm, then sign in');
    } catch (e) { setAuthErr(friendlyAuthError((e as Error).message, mode)); }
    finally { setBusy(false); }
  }
  const run = async (f: () => Promise<unknown>) => { setBusy(true); try { await f(); } catch (e) { toast((e as Error).message); } finally { setBusy(false); } };
  const unlinked = list('people').filter((p) => !p.userId);
  const meLinked = s.session && list('people').some((p) => p.userId === s.session!.user.id);

  return (
    <>
      <Header title="Sync & sharing" onBack={() => back()} />
      <div className="form">
        {s.status === 'off' && (
          <>
            <p>Right now everything is saved on this device only. Connect a free Supabase project so your wife and friends see the same balances on their phones.</p>
            <label>Supabase project URL<input value={url} onChange={(e) => setUrl(e.target.value.trim())} placeholder="https://xxxx.supabase.co" /></label>
            <label>Anon public key<input value={key} onChange={(e) => setKey(e.target.value.trim())} /></label>
            <button className="btn wide" disabled={!url || !key} onClick={() => saveCfg({ url, key })}>Connect</button>
          </>
        )}
        {s.status === 'signed-out' && (
          <form ref={formRef} className="form" onSubmit={(ev) => { ev.preventDefault(); auth('in'); }}>
            <p>Sign in, or create an account with your email. Use the same app link your friend sent you.</p>
            <label>Email<input name="email" type="email" inputMode="email" autoComplete="username" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} onInput={(e) => setEmail((e.target as HTMLInputElement).value)} /></label>
            <label>Password (at least 6 characters)<input name="password" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} onInput={(e) => setPw((e.target as HTMLInputElement).value)} /></label>
            {authErr && <div className="err">{authErr}</div>}
            <div className="two">
              <button type="submit" className="btn wide" disabled={busy}>Sign in</button>
              <button type="button" className="btn ghost wide" disabled={busy} onClick={() => auth('up')}>Create account</button>
            </div>
          </form>
        )}
        {s.status === 'no-ledger' && (
          <>
            <p>Signed in as <b>{s.session?.user.email}</b>.</p>
            <fieldset><legend>Start sharing (first person only)</legend>
              <p className="small muted">Uploads what is on this device and gives you an invite code for everyone else.</p>
              <label>Name<input value={name} onChange={(e) => setName(e.target.value)} /></label>
              <button className="btn wide" disabled={busy || !settings.meId} onClick={() => run(() => createLedger(name))}>Create shared space</button>
            </fieldset>
            <fieldset><legend>Join with an invite code</legend>
              <label>Invite code<input value={code} onChange={(e) => setCode(e.target.value)} placeholder="8 letters" /></label>
              <button className="btn ghost wide" disabled={busy || !code} onClick={() => run(() => joinLedger(code))}>Join</button>
            </fieldset>
            <button className="link" onClick={() => signOut()}>Sign out</button>
          </>
        )}
        {s.ledgerId && s.session && (
          <>
            <div className="card pad">
              <p>Shared space: <b>{s.ledgerName}</b></p>
              <p>Status: <b>{s.status}</b>{s.statusMsg && <small className="err"> {s.statusMsg}</small>}</p>
              <p>Invite code: <b className="code">{s.joinCode}</b> <button className="btn small ghost" onClick={() => { navigator.clipboard.writeText(`Join me on SplitMate: ${location.origin}${location.pathname} — invite code ${s.joinCode}`); toast('Invite copied'); }}>Copy invite</button></p>
              <p className="small muted">Signed in as {s.session.user.email}</p>
              <div className="two"><button className="btn ghost" onClick={() => syncNow()}>Sync now</button><button className="btn ghost" onClick={() => signOut()}>Sign out</button></div>
            </div>
            {!meLinked && (
              <fieldset><legend>Which person are you?</legend>
                <p className="small muted">Pick your name so balances say “you”.</p>
                <div className="chips">
                  {unlinked.map((p) => <button key={p.id} className="chip" onClick={() => { put('people', { ...p, userId: s.session!.user.id, email: s.session!.user.email }); setSettings({ meId: p.id }); toast(`Welcome, ${p.name}`); }}>{p.name}</button>)}
                  <button className="chip" onClick={() => go('/onboard?link=1')}>I'm not listed</button>
                </div>
              </fieldset>
            )}
          </>
        )}
        {s.status !== 'off' && !import.meta.env.VITE_SUPABASE_URL && <button className="link" onClick={() => { if (confirm('Disconnect sync on this device?')) saveCfg(null); }}>Disconnect Supabase</button>}
        <p className="small muted">{Object.keys(data.expenses).length} records on this device.</p>
      </div>
    </>
  );
}

export function Rules() {
  const { settings } = useStore();
  const [edit, setEdit] = useState<Rule | null>(null);
  const rules = list('rules');
  return (
    <>
      <Header title="Merchant rules" onBack={() => back()} right={<button className="btn small" onClick={() => setEdit({ id: uid(), updatedAt: 0, match: '', splitWith: [] })}>+ Add</button>} />
      <p className="muted pad-x small">When a description contains the text, SplitMate sets the category and who it’s split with. Used when adding expenses and importing statements.</p>
      {edit && (
        <div className="card pad form">
          <label>When description contains<input autoFocus value={edit.match} onChange={(e) => setEdit({ ...edit, match: e.target.value })} placeholder="Woolworths" /></label>
          <label>Category<select value={edit.category ?? ''} onChange={(e) => setEdit({ ...edit, category: e.target.value || undefined })}><option value="">Auto</option>{Object.keys(CATEGORIES).map((c) => <option key={c}>{c}</option>)}</select></label>
          <fieldset><legend>Split equally with (empty = personal)</legend>
            <PeoplePicker ids={list('people').map((p) => p.id).filter((p) => p !== settings.meId)} value={edit.splitWith ?? []} onChange={(v) => setEdit({ ...edit, splitWith: v })} />
          </fieldset>
          <label>Group<select value={edit.groupId ?? ''} onChange={(e) => setEdit({ ...edit, groupId: e.target.value || null })}><option value="">No group</option>{list('groups').map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>
          <div className="two">
            <button className="btn" onClick={() => { if (!edit.match.trim()) return toast('Enter some text to match'); put('rules', edit); setEdit(null); }}>Save rule</button>
            <button className="btn ghost" onClick={() => setEdit(null)}>Cancel</button>
            {getData().rules[edit.id] && <button className="btn danger" onClick={() => { remove('rules', edit.id); setEdit(null); }}>Delete</button>}
          </div>
        </div>
      )}
      <div className="card list">
        {rules.map((r) => (
          <button key={r.id} className="row" onClick={() => setEdit(r)}>
            <span className="cat">{catEmoji(r.category ?? 'General')}</span>
            <div className="grow"><b>“{r.match}”</b><small>{r.category ?? 'auto category'} · {r.splitWith?.length ? `split with ${r.splitWith.map(personName).join(', ')}` : 'personal'}</small></div>
          </button>
        ))}
        {!rules.length && !edit && <div className="pad muted">No rules yet. Try “Woolworths” → Groceries, split with your wife.</div>}
      </div>
    </>
  );
}

export function RecurringPage() {
  const { settings } = useStore();
  const items = list('recurring');
  return (
    <>
      <Header title="Recurring" onBack={() => back()} />
      <p className="muted pad-x small">To add one, create an expense and choose “Repeat”. New copies are added automatically on their date.</p>
      <div className="card list">
        {items.map((r) => (
          <div key={r.id} className="row">
            <span className="cat">{catEmoji(r.template.category)}</span>
            <div className="grow"><b>{r.template.description}</b><small>{money(r.template.amount, r.template.currency)} · {r.frequency} · next {fmtDate(r.nextDate)}</small></div>
            <button className="btn small ghost" onClick={() => put('recurring', { ...r, active: !r.active })}>{r.active ? 'Pause' : 'Resume'}</button>
            <button className="icon" onClick={() => { if (confirm('Stop this recurring expense? Past copies stay.')) remove('recurring', r.id); }}>✕</button>
          </div>
        ))}
        {!items.length && <div className="pad muted">No recurring expenses. Rent, Netflix and bills are good candidates.</div>}
      </div>
      <p className="muted small pad-x">Amounts shown in original currency; balances use {settings.homeCurrency}.</p>
    </>
  );
}

export function friendlyAuthError(msg: string, mode: 'in' | 'up') {
  const m = msg.toLowerCase();
  if (m.includes('anonymous')) return 'Please type your email and password first.';
  if (m.includes('invalid login')) return mode === 'in' ? 'Wrong email or password. New here? Tap “Create account” instead.' : 'Wrong email or password.';
  if (m.includes('already registered') || m.includes('already exists')) return 'You already have an account with this email. Tap “Sign in” instead.';
  if (m.includes('email not confirmed')) return 'Please confirm your email first (check your inbox), then sign in.';
  if (m.includes('password') && (m.includes('least') || m.includes('weak') || m.includes('short'))) return 'That password is too short or too simple. Try at least 6 characters.';
  if (m.includes('rate limit') || m.includes('too many')) return 'Too many tries. Please wait a minute and try again.';
  if (m.includes('fetch') || m.includes('network')) return 'Can’t reach the server. Check your internet connection.';
  if (m.includes('invalid') && m.includes('email')) return 'That email address doesn’t look right.';
  return msg;
}
