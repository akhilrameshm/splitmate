// All money values are integer cents.

export interface Base {
  id: string;
  updatedAt: number; // ms epoch, for last-write-wins sync
  deleted?: boolean;
}

export interface Person extends Base {
  name: string;
  email?: string;
  payId?: string; // PayID / phone / email for payments
  bank?: string; // BSB + account, free text
  userId?: string; // Supabase auth user linked to this person
}

export interface Group extends Base {
  name: string;
  emoji?: string;
  memberIds: string[];
  simplify: boolean;
  trip?: { budget?: number; start?: string; end?: string };
}

export type SplitType = 'equal' | 'exact' | 'percent' | 'shares' | 'items';

export interface BillItem {
  name: string;
  amount: number; // cents
  personIds: string[]; // empty = everyone in split
}

export interface Expense extends Base {
  kind: 'expense' | 'payment';
  groupId: string | null;
  description: string;
  amount: number; // cents in `currency`
  currency: string;
  rate: number; // 1 unit of currency = rate units of home currency
  date: string; // YYYY-MM-DD
  category: string;
  paidBy: Record<string, number>; // personId -> cents (in `currency`)
  splitType: SplitType;
  // equal: personId -> 1 (included); exact: cents; percent: 0-100; shares: weight
  split: Record<string, number>;
  items?: BillItem[];
  notes?: string;
  receipt?: string; // compressed data URL
  importKey?: string; // for de-duplicating statement imports
  recurringId?: string;
  createdBy?: string;
}

export interface Recurring extends Base {
  template: Omit<Expense, keyof Base | 'date' | 'recurringId'>;
  frequency: 'weekly' | 'fortnightly' | 'monthly' | 'yearly';
  nextDate: string;
  active: boolean;
}

export interface Rule extends Base {
  match: string; // case-insensitive substring of description
  category?: string;
  // who shares it with me; empty = personal
  splitWith?: string[];
  groupId?: string | null;
}

export interface Settings {
  meId: string | null;
  homeCurrency: string;
  lastImportSplitWith?: string[];
  lastImportGroupId?: string | null;
}

export interface Data {
  people: Record<string, Person>;
  groups: Record<string, Group>;
  expenses: Record<string, Expense>;
  recurring: Record<string, Recurring>;
  rules: Record<string, Rule>;
}

export type Collection = keyof Data;
