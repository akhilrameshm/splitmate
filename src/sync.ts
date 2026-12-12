import { createClient, type SupabaseClient, type Session } from '@supabase/supabase-js';
import { clearDirty, getData, getSettings, list, mergeRemote, put, setSettings, takeDirty } from './store';
import type { Base, Collection } from './types';

const CFG_KEY = 'splitmate.supabase.v1';
const SYNC_KEY = 'splitmate.sync.v1';

export interface SyncCfg { url: string; key: string }
interface SyncState { ledgerId?: string; ledgerName?: string; joinCode?: string; lastPull?: string }

export function getCfg(): SyncCfg | null {
  const env = { url: import.meta.env.VITE_SUPABASE_URL as string, key: import.meta.env.VITE_SUPABASE_ANON_KEY as string };
  if (env.url && env.key) return env;
  try { return JSON.parse(localStorage.getItem(CFG_KEY) || 'null'); } catch { return null; }
}
export function saveCfg(c: SyncCfg | null) {
  if (c) localStorage.setItem(CFG_KEY, JSON.stringify(c)); else localStorage.removeItem(CFG_KEY);
  location.reload();
}

let state: SyncState = (() => { try { return JSON.parse(localStorage.getItem(SYNC_KEY) || '{}'); } catch { return {}; } })();
const saveState = (p: Partial<SyncState>) => { state = { ...state, ...p }; localStorage.setItem(SYNC_KEY, JSON.stringify(state)); notify(); };
export const syncState = () => state;

let client: SupabaseClient | null = null;
export function sb(): SupabaseClient | null {
  if (client) return client;
  const c = getCfg();
  if (!c) return null;
  client = createClient(c.url, c.key, { auth: { persistSession: true, autoRefreshToken: true } });
  return client;
}

// --- status for UI ---
export type Status = 'off' | 'signed-out' | 'no-ledger' | 'syncing' | 'synced' | 'offline' | 'error';
let status: Status = 'off';
let statusMsg = '';
let session: Session | null = null;
const subs = new Set<() => void>();
function notify() { subs.forEach((f) => f()); }
function setStatus(s: Status, msg = '') { status = s; statusMsg = msg; notify(); }
export const getStatus = () => ({ status, statusMsg, session, ...state });
export function onStatus(f: () => void) { subs.add(f); return () => { subs.delete(f); }; }

const COLLECTIONS: Collection[] = ['people', 'groups', 'expenses', 'recurring', 'rules'];

export async function initSync() {
  const c = sb();
  if (!c) return setStatus('off');
  const { data } = await c.auth.getSession();
  session = data.session;
  c.auth.onAuthStateChange((_e, s) => { session = s; afterAuth(); });
  afterAuth();
  window.addEventListener('online', () => syncNow());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncNow(); });
}

let channel: ReturnType<SupabaseClient['channel']> | null = null;
function afterAuth() {
  if (!session) return setStatus('signed-out');
  if (!state.ledgerId) return setStatus('no-ledger');
  linkMe();
  syncNow();
  const c = sb()!;
  if (!channel) {
    channel = c.channel('records-' + state.ledgerId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'records', filter: `ledger_id=eq.${state.ledgerId}` },
        (p) => { const r = p.new as { collection: Collection; data: Base }; if (r?.data) mergeRemote(r.collection, [r.data]); })
      .subscribe();
  }
}

/** Make sure this device knows which person is "me" for the signed-in user. */
function linkMe() {
  const uidv = session?.user.id;
  if (!uidv) return;
  const mine = list('people').find((p) => p.userId === uidv);
  const s = getSettings();
  if (mine && s.meId !== mine.id) setSettings({ meId: mine.id });
  else if (!mine && s.meId && getData().people[s.meId] && !getData().people[s.meId].userId) {
    put('people', { ...getData().people[s.meId], userId: uidv, email: session!.user.email });
  }
}

let running = false;
let again = false;
export async function syncNow() {
  const c = sb();
  if (!c || !session || !state.ledgerId) return;
  if (running) { again = true; return; }
  running = true;
  setStatus('syncing');
  try {
    // push
    const keys = takeDirty();
    if (keys.length) {
      const d = getData();
      const recs = keys.map((k) => {
        const [col, ...rest] = k.split(':');
        const r = (d as unknown as Record<string, Record<string, Base>>)[col]?.[rest.join(':')];
        return r ? { collection: col, id: r.id, data: r, updated_at: r.updatedAt } : null;
      }).filter(Boolean);
      for (let i = 0; i < recs.length; i += 200) {
        const { error } = await c.rpc('push_records', { l: state.ledgerId, recs: recs.slice(i, i + 200) });
        if (error) throw error;
      }
      clearDirty(keys);
    }
    // pull
    let since = state.lastPull || '1970-01-01T00:00:00Z';
    for (;;) {
      const { data, error } = await c.from('records').select('collection,data,server_at')
        .eq('ledger_id', state.ledgerId).gt('server_at', since).order('server_at').limit(1000);
      if (error) throw error;
      if (!data.length) break;
      for (const col of COLLECTIONS) mergeRemote(col, data.filter((r) => r.collection === col).map((r) => r.data));
      since = data[data.length - 1].server_at;
      if (data.length < 1000) break;
    }
    saveState({ lastPull: since });
    linkMe();
    setStatus('synced');
  } catch (e: unknown) {
    const msg = (e as Error)?.message ?? String(e);
    setStatus(navigator.onLine ? 'error' : 'offline', msg);
  } finally {
    running = false;
    if (again) { again = false; syncNow(); }
  }
}

let pushTimer: ReturnType<typeof setTimeout> | undefined;
export function schedulePush() { clearTimeout(pushTimer); pushTimer = setTimeout(syncNow, 800); }

// --- auth + ledgers ---
export async function signUp(email: string, password: string) {
  if (!email.trim() || !password) throw new Error('Please type your email and password first.');
  const { data, error } = await sb()!.auth.signUp({ email, password });
  if (error) throw error;
  return data.session ? 'signed-in' : 'check-email';
}
export async function signIn(email: string, password: string) {
  if (!email.trim() || !password) throw new Error('Please type your email and password first.');
  const { error } = await sb()!.auth.signInWithPassword({ email, password });
  if (error) throw error;
}
export async function signOut() {
  await sb()!.auth.signOut();
  saveState({ ledgerId: undefined, lastPull: undefined, joinCode: undefined, ledgerName: undefined });
}

export async function createLedger(name: string) {
  const { data, error } = await sb()!.rpc('create_ledger', { lname: name });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  saveState({ ledgerId: row.id, joinCode: row.join_code, ledgerName: name, lastPull: undefined });
  // everything already on this device needs uploading
  for (const col of COLLECTIONS) for (const r of list(col)) put(col, r as never);
  afterAuth();
}

export async function joinLedger(code: string) {
  const { data, error } = await sb()!.rpc('join_ledger', { code: code.trim().toLowerCase() });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  saveState({ ledgerId: row.id, joinCode: row.join_code, ledgerName: row.name, lastPull: undefined });
  afterAuth();
}
