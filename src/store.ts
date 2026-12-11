import { useSyncExternalStore } from 'react';
import type { Base, Collection, Data, Expense, Settings } from './types';
import { addInterval, today } from './logic';

const DATA_KEY = 'splitmate.data.v1';
const SETTINGS_KEY = 'splitmate.settings.v1';
const DIRTY_KEY = 'splitmate.dirty.v1';

const empty = (): Data => ({ people: {}, groups: {}, expenses: {}, recurring: {}, rules: {} });

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
}

let data: Data = load(DATA_KEY, empty());
let settings: Settings = load<Settings>(SETTINGS_KEY, { meId: null, homeCurrency: 'AUD' });
// records changed locally that still need pushing: "collection:id"
let dirty: Set<string> = new Set(load<{ v: string[] }>(DIRTY_KEY, { v: [] }).v);
let version = 0;
const listeners = new Set<() => void>();

function emit() {
  version++;
  listeners.forEach((l) => l());
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;
function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(DATA_KEY, JSON.stringify(data));
      localStorage.setItem(DIRTY_KEY, JSON.stringify({ v: [...dirty] }));
    } catch (e) {
      console.error('Save failed (storage full?)', e);
      alert('Could not save: device storage is full. Try removing some receipt photos.');
    }
  }, 50);
}

export const getData = () => data;
export const getSettings = () => settings;

export function subscribe(l: () => void) {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

export function useStore() {
  useSyncExternalStore(subscribe, () => version);
  return { data, settings };
}

export const list = <C extends Collection>(c: C) =>
  Object.values(data[c]).filter((r) => !r.deleted) as Data[C][string][];

export function put<C extends Collection>(c: C, rec: Omit<Data[C][string], 'updatedAt'> & { updatedAt?: number }) {
  const r = { ...rec, updatedAt: Date.now() } as Data[C][string];
  data = { ...data, [c]: { ...data[c], [r.id]: r } };
  dirty.add(`${c}:${r.id}`);
  persist();
  emit();
  return r;
}

export function remove(c: Collection, id: string) {
  const r = data[c][id];
  if (r) put(c, { ...r, deleted: true } as never);
}

export function setSettings(patch: Partial<Settings>) {
  settings = { ...settings, ...patch };
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  emit();
}

/** Merge records from the server; newer updatedAt wins. Returns true if anything changed. */
export function mergeRemote(c: Collection, recs: Base[]) {
  let changed = false;
  const next = { ...data[c] } as Record<string, Base>;
  for (const r of recs) {
    const cur = next[r.id];
    if (!cur || r.updatedAt > cur.updatedAt) {
      next[r.id] = r;
      dirty.delete(`${c}:${r.id}`);
      changed = true;
    }
  }
  if (changed) {
    data = { ...data, [c]: next } as Data;
    persist();
    emit();
  }
  return changed;
}

export const takeDirty = () => [...dirty];
export function clearDirty(keys: string[]) {
  keys.forEach((k) => dirty.delete(k));
  persist();
}

export function replaceAll(d: Data) {
  data = { ...empty(), ...d };
  for (const c of Object.keys(data) as Collection[]) for (const id of Object.keys(data[c])) dirty.add(`${c}:${id}`);
  persist();
  emit();
}

/** Create any recurring expenses that have come due. */
export function runRecurring() {
  const t = today();
  for (const r of list('recurring')) {
    if (!r.active) continue;
    let next = r.nextDate;
    let guard = 0;
    while (next <= t && guard++ < 60) {
      // deterministic id so two synced devices never create the same bill twice
      const e: Expense = { ...r.template, id: `rec-${r.id}-${next}`, date: next, recurringId: r.id, updatedAt: Date.now() };
      if (!data.expenses[e.id]) put('expenses', e);
      next = addInterval(next, r.frequency);
    }
    if (next !== r.nextDate) put('recurring', { ...r, nextDate: next });
  }
}

export function me() {
  return settings.meId ? data.people[settings.meId] : undefined;
}

export function personName(id: string) {
  if (id === settings.meId) return 'You';
  return data.people[id]?.name ?? 'Someone';
}
