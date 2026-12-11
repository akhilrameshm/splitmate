import { describe, it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import { allocate, owedShares, netBalances, pairwise, simplify, addInterval, guessCategory } from '../src/logic';
import { guessMapping, extract, parseDate, parseAmount, type Sheet } from '../src/excel';
import { parseBillText } from '../src/ocr';
import type { Expense } from '../src/types';

const ex = (p: Partial<Expense>): Expense => ({ id: Math.random() + '', updatedAt: 1, kind: 'expense', groupId: null, description: '', amount: 0, currency: 'AUD', rate: 1, date: '2026-12-01', category: 'General', paidBy: {}, splitType: 'equal', split: {}, ...p });

describe('splits', () => {
  it('allocate sums exactly', () => {
    const a = allocate(1000, { a: 1, b: 1, c: 1 });
    expect(Object.values(a).reduce((s, v) => s + v, 0)).toBe(1000);
    expect(Object.values(a).sort()).toEqual([333, 333, 334]);
  });
  it('percent and shares', () => {
    expect(owedShares(ex({ amount: 10000, splitType: 'percent', split: { a: 60, b: 40 } }))).toEqual({ a: 6000, b: 4000 });
    expect(owedShares(ex({ amount: 9000, splitType: 'shares', split: { a: 2, b: 1 } }))).toEqual({ a: 6000, b: 3000 });
  });
  it('items with surcharge spread proportionally', () => {
    const o = owedShares(ex({ amount: 3300, splitType: 'items', split: { a: 1, b: 1 }, items: [
      { name: 'steak', amount: 2000, personIds: ['a'] }, { name: 'chips', amount: 1000, personIds: [] }] }));
    expect(o.a + o.b).toBe(3300);
    expect(o.a).toBe(2500 + 250); // extra 300 split 2500:500
  });
  it('balances, pairwise and simplify', () => {
    const es = [
      ex({ amount: 3000, paidBy: { a: 3000 }, split: { a: 1, b: 1, c: 1 } }),
      ex({ amount: 3000, paidBy: { b: 3000 }, split: { b: 1, c: 1, a: 1 } }),
    ];
    const net = netBalances(es);
    expect(net).toEqual({ a: 1000, b: 1000, c: -2000 });
    expect(pairwise(es).a.c).toBe(1000);
    const plan = simplify(net);
    expect(plan.length).toBe(2);
    expect(plan.every((t) => t.from === 'c')).toBe(true);
  });
  it('foreign currency converts to home', () => {
    expect(netBalances([ex({ amount: 10000, currency: 'USD', rate: 1.5, paidBy: { a: 10000 }, split: { a: 1, b: 1 } })])).toEqual({ a: 7500, b: -7500 });
  });
  it('monthly interval clamps', () => {
    expect(addInterval('2026-01-31', 'monthly')).toBe('2026-02-28');
    expect(addInterval('2026-12-15', 'monthly')).toBe('2027-01-15');
  });
  it('guesses categories', () => {
    expect(guessCategory('WOOLWORTHS 1234 SYDNEY')).toBe('Groceries');
    expect(guessCategory('NETFLIX.COM')).toBe('Entertainment');
  });
});

describe('statement import', () => {
  it('parses AU dates and amounts', () => {
    expect(parseDate('05/11/2026')).toBe('2026-11-05');
    expect(parseDate('5 Nov 2026')).toBe('2026-11-05');
    expect(parseDate(new Date(Date.UTC(2026, 10, 5)))).toBe('2026-11-05');
    expect(parseAmount('$1,234.50')).toBe(123450);
    expect(parseAmount('45.00 CR')).toBe(-4500);
    expect(parseAmount('(12.00)')).toBe(-1200);
  });
  it('reads highlighted rows from a real xlsx', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Statement');
    ws.addRow(['ANZ Credit Card Statement']);
    ws.addRow(['Date', 'Transaction details', 'Amount']);
    ws.addRow([new Date(Date.UTC(2026, 10, 3)), 'WOOLWORTHS 1234 SYDNEY', -84.2]);
    ws.addRow(['04/11/2026', 'UBER *TRIP', -23.5]);
    ws.addRow([new Date(Date.UTC(2026, 10, 6)), 'DAN MURPHYS', -60]);
    ws.addRow([new Date(Date.UTC(2026, 10, 7)), 'PAYMENT THANK YOU', 500]);
    for (const r of [3, 5]) ws.getRow(r).eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFF00' } }; });
    const buf = await wb.xlsx.writeBuffer();
    const wb2 = new ExcelJS.Workbook();
    await wb2.xlsx.load(buf as ArrayBuffer);
    // mimic readStatement for node
    const { readStatement } = await import('../src/excel');
    const file = { name: 's.xlsx', type: '', arrayBuffer: async () => buf } as unknown as File;
    const sheets: Sheet[] = await readStatement(file);
    const m = guessMapping(sheets[0].rows);
    expect(m.headerRow).toBe(1);
    const t = extract(sheets[0].rows, m);
    expect(t.map((x) => [x.date, x.amount, !!x.highlight])).toEqual([
      ['2026-11-03', 8420, true], ['2026-11-04', 2350, false], ['2026-11-06', 6000, true], ['2026-11-07', -50000, false],
    ]);
  });
});

describe('bill text', () => {
  it('finds items and total', () => {
    const b = parseBillText(`THE LOCAL CAFE\n12/12/2026 10:31\nFlat White 4.50\nAvo Toast 18.00\nEggs Benedict 21.50\nSunday surcharge 10% 4.40\nSUBTOTAL 44.00\nTOTAL $48.40\nGST INCLUDED 4.40\nVISA 48.40`);
    expect(b.items.map((i) => i.amount)).toEqual([450, 1800, 2150]);
    expect(b.total).toBe(4840);
    expect(b.extras.length).toBe(1);
    expect(b.date).toBe('2026-12-12');
    expect(b.merchant).toBe('THE LOCAL CAFE');
  });
});
