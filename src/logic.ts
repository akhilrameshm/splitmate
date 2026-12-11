import type { Expense, Rule } from './types';

export const uid = () =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 9);

export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const toCents = (s: string | number): number => {
  const n = typeof s === 'number' ? s : parseFloat(String(s).replace(/[^0-9.\-]/g, ''));
  return isFinite(n) ? Math.round(n * 100) : 0;
};

export function money(cents: number, currency = 'AUD', signed = false): string {
  const v = (signed ? cents : Math.abs(cents)) / 100;
  try {
    return new Intl.NumberFormat('en-AU', { style: 'currency', currency }).format(v);
  } catch {
    return `${currency} ${v.toFixed(2)}`;
  }
}

/** Split `total` cents in proportion to `weights`, distributing rounding remainder so the parts sum exactly. */
export function allocate(total: number, weights: Record<string, number>): Record<string, number> {
  const ids = Object.keys(weights).filter((k) => weights[k] > 0);
  const out: Record<string, number> = {};
  const sumW = ids.reduce((s, k) => s + weights[k], 0);
  if (!ids.length || sumW <= 0) return out;
  let assigned = 0;
  const fracs: [string, number][] = [];
  for (const k of ids) {
    const exact = (total * weights[k]) / sumW;
    const floor = Math.trunc(exact);
    out[k] = floor;
    assigned += floor;
    fracs.push([k, exact - floor]);
  }
  let rem = total - assigned;
  const step = rem >= 0 ? 1 : -1;
  fracs.sort((a, b) => (step > 0 ? b[1] - a[1] : a[1] - b[1]));
  for (let i = 0; rem !== 0 && fracs.length; i = (i + 1) % fracs.length) {
    out[fracs[i][0]] += step;
    rem -= step;
  }
  return out;
}

/** How much each person consumed, in the expense's own currency (cents). */
export function owedShares(e: Pick<Expense, 'amount' | 'splitType' | 'split' | 'items'>): Record<string, number> {
  const { amount, split } = e;
  switch (e.splitType) {
    case 'equal':
    case 'shares':
    case 'percent':
      return allocate(amount, split);
    case 'exact': {
      const out: Record<string, number> = {};
      for (const [k, v] of Object.entries(split)) if (v) out[k] = v;
      return out;
    }
    case 'items': {
      // Each item goes to its people (or everyone in `split`); anything left over
      // (surcharges, tips, rounding) is spread in proportion to item totals.
      const everyone = Object.keys(split).filter((k) => split[k] > 0);
      const out: Record<string, number> = {};
      let itemsTotal = 0;
      for (const it of e.items ?? []) {
        const who = it.personIds.length ? it.personIds : everyone;
        const w: Record<string, number> = {};
        who.forEach((p) => (w[p] = 1));
        for (const [p, c] of Object.entries(allocate(it.amount, w))) out[p] = (out[p] ?? 0) + c;
        itemsTotal += it.amount;
      }
      const extra = amount - itemsTotal;
      if (extra !== 0) {
        const base = Object.keys(out).length ? out : Object.fromEntries(everyone.map((p) => [p, 1]));
        for (const [p, c] of Object.entries(allocate(extra, { ...base }))) out[p] = (out[p] ?? 0) + c;
      }
      return out;
    }
  }
}

export const toHome = (cents: number, rate: number) => Math.round(cents * (rate || 1));

/** Net balance per person in home currency: positive = is owed money. */
export function netBalances(expenses: Expense[]): Record<string, number> {
  const net: Record<string, number> = {};
  for (const e of expenses) {
    if (e.deleted) continue;
    const owed = owedShares(e);
    for (const [p, c] of Object.entries(e.paidBy)) net[p] = (net[p] ?? 0) + toHome(c, e.rate);
    for (const [p, c] of Object.entries(owed)) net[p] = (net[p] ?? 0) - toHome(c, e.rate);
  }
  return net;
}

/** pair[a][b] > 0 means b owes a. Computed per expense: each consumer owes payers in proportion to what they paid. */
export function pairwise(expenses: Expense[]): Record<string, Record<string, number>> {
  const m: Record<string, Record<string, number>> = {};
  const add = (a: string, b: string, v: number) => {
    if (a === b || !v) return;
    (m[a] ??= {})[b] = (m[a][b] ?? 0) + v;
    (m[b] ??= {})[a] = (m[b][a] ?? 0) - v;
  };
  for (const e of expenses) {
    if (e.deleted) continue;
    const owed = owedShares(e);
    const totalPaid = Object.values(e.paidBy).reduce((s, v) => s + v, 0);
    if (!totalPaid) continue;
    for (const [debtor, share] of Object.entries(owed)) {
      const parts = allocate(toHome(share, e.rate), e.paidBy);
      for (const [payer, v] of Object.entries(parts)) add(payer, debtor, v);
    }
  }
  return m;
}

export interface Transfer { from: string; to: string; amount: number }

/** Fewest-payments settle plan from net balances (greedy largest-first). */
export function simplify(net: Record<string, number>): Transfer[] {
  const cred = Object.entries(net).filter(([, v]) => v > 0).map(([k, v]) => ({ k, v }));
  const debt = Object.entries(net).filter(([, v]) => v < 0).map(([k, v]) => ({ k, v: -v }));
  const out: Transfer[] = [];
  while (cred.length && debt.length) {
    cred.sort((a, b) => b.v - a.v);
    debt.sort((a, b) => b.v - a.v);
    const c = cred[0], d = debt[0];
    const amt = Math.min(c.v, d.v);
    if (amt > 0) out.push({ from: d.k, to: c.k, amount: amt });
    c.v -= amt; d.v -= amt;
    if (c.v <= 0) cred.shift();
    if (d.v <= 0) debt.shift();
  }
  return out;
}

/** Non-simplified plan: settle each pair directly. */
export function pairTransfers(expenses: Expense[], memberIds?: string[]): Transfer[] {
  const m = pairwise(expenses);
  const out: Transfer[] = [];
  for (const a of Object.keys(m)) for (const [b, v] of Object.entries(m[a])) {
    if (v > 0 && (!memberIds || (memberIds.includes(a) && memberIds.includes(b)))) out.push({ from: b, to: a, amount: v });
  }
  return out;
}

export const CATEGORIES: Record<string, { emoji: string; words: string[] }> = {
  Groceries: { emoji: '🛒', words: ['woolworths', 'woolies', 'coles', 'aldi', 'iga', 'harris farm', 'costco', 'foodworks', 'grocer', 'supermarket'] },
  'Eating out': { emoji: '🍽️', words: ['restaurant', 'cafe', 'coffee', 'mcdonald', 'kfc', 'hungry jack', 'uber eats', 'ubereats', 'doordash', 'menulog', 'grill', 'sushi', 'pizza', 'bar ', 'pub', 'bakery', 'domino', 'guzman', 'nando'] },
  Transport: { emoji: '🚗', words: ['uber', 'didi', 'ola ', 'taxi', 'opal', 'myki', 'go card', 'transport', 'linkt', 'etoll', 'parking', 'wilson', 'secure park'] },
  Fuel: { emoji: '⛽', words: ['bp ', 'shell', 'caltex', 'ampol', '7-eleven', '7 eleven', 'united petrol', 'metro petrol', 'fuel'] },
  Utilities: { emoji: '💡', words: ['agl', 'origin', 'energy', 'electric', 'water', 'gas ', 'telstra', 'optus', 'vodafone', 'tpg', 'aussie broadband', 'internet', 'nbn'] },
  Rent: { emoji: '🏠', words: ['rent', 'real estate', 'strata', 'mortgage'] },
  Shopping: { emoji: '🛍️', words: ['amazon', 'kmart', 'target', 'big w', 'myer', 'david jones', 'jb hi-fi', 'jb hifi', 'harvey norman', 'bunnings', 'ikea', 'officeworks', 'uniqlo', 'ebay'] },
  Entertainment: { emoji: '🎬', words: ['netflix', 'spotify', 'stan', 'disney', 'binge', 'kayo', 'youtube', 'cinema', 'event', 'hoyts', 'ticketek', 'ticketmaster', 'apple.com', 'google play', 'steam'] },
  Health: { emoji: '💊', words: ['chemist', 'pharmacy', 'priceline', 'medical', 'doctor', 'dental', 'hospital', 'medibank', 'bupa', 'hcf', 'nib', 'physio', 'gym', 'fitness'] },
  Travel: { emoji: '✈️', words: ['qantas', 'virgin', 'jetstar', 'airline', 'airbnb', 'booking.com', 'hotel', 'expedia', 'agoda', 'motel'] },
  Insurance: { emoji: '🛡️', words: ['insurance', 'nrma', 'aami', 'allianz', 'youi', 'budget direct'] },
  Kids: { emoji: '🧸', words: ['childcare', 'school', 'toys'] },
  Gifts: { emoji: '🎁', words: ['gift', 'flowers', 'florist'] },
  General: { emoji: '🧾', words: [] },
  Payment: { emoji: '💸', words: [] },
};

export function guessCategory(desc: string): string {
  const d = ` ${desc.toLowerCase()} `;
  for (const [cat, { words }] of Object.entries(CATEGORIES)) if (words.some((w) => d.includes(w))) return cat;
  return 'General';
}

export const catEmoji = (c: string) => CATEGORIES[c]?.emoji ?? '🧾';

export function matchRule(desc: string, rules: Rule[]): Rule | undefined {
  const d = desc.toLowerCase();
  return rules
    .filter((r) => !r.deleted && r.match.trim() && d.includes(r.match.trim().toLowerCase()))
    .sort((a, b) => b.match.length - a.match.length)[0];
}

export function addInterval(date: string, f: 'weekly' | 'fortnightly' | 'monthly' | 'yearly'): string {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (f === 'weekly') dt.setUTCDate(dt.getUTCDate() + 7);
  else if (f === 'fortnightly') dt.setUTCDate(dt.getUTCDate() + 14);
  else if (f === 'monthly') {
    const target = m; // keep day-of-month, clamp to month end
    dt.setUTCDate(1); dt.setUTCMonth(target);
    const last = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).getUTCDate();
    dt.setUTCDate(Math.min(d, last));
  } else dt.setUTCFullYear(y + 1);
  return dt.toISOString().slice(0, 10);
}

export const normKey = (date: string, amount: number, desc: string) =>
  `${date}|${amount}|${desc.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 40)}`;

export function fmtDate(d: string) {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(y, m - 1, day).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' });
}
