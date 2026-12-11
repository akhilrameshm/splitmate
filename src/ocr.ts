// Bill scanning: runs text recognition on the device (no data leaves the phone),
// then pulls out line items and the total.
import { toCents } from './logic';

export interface ParsedBill { merchant: string; date: string | null; items: { name: string; amount: number }[]; total: number | null; extras: { name: string; amount: number }[]; text: string }

export async function imageToCanvas(file: File, max = 2000): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const scale = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally { URL.revokeObjectURL(url); }
}

/** Small JPEG kept on the expense as the receipt photo. */
export async function receiptThumb(file: File): Promise<string> {
  const c = await imageToCanvas(file, 900);
  return c.toDataURL('image/jpeg', 0.6);
}

export async function scanBill(file: File, onProgress?: (p: number) => void): Promise<ParsedBill> {
  const canvas = await imageToCanvas(file);
  // grayscale + contrast boost helps with thermal-paper receipts
  const ctx = canvas.getContext('2d')!;
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < img.data.length; i += 4) {
    const g = 0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2];
    const v = Math.max(0, Math.min(255, (g - 128) * 1.5 + 128));
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
  }
  ctx.putImageData(img, 0, 0);
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng', 1, { logger: (m: { status: string; progress: number }) => m.status === 'recognizing text' && onProgress?.(m.progress) });
  try {
    const { data } = await worker.recognize(canvas);
    return parseBillText(data.text);
  } finally {
    await worker.terminate();
  }
}

const SKIP = /\b(sub\s*-?total|gst|tax incl|incl(uding|\.)? gst|change|cash|eftpos|visa|mastercard|amex|card|tendered|balance|rounding|savings|you saved|abn|tel|phone|invoice|receipt no)\b/i;
const TOTAL = /\b(total|amount due|to pay|grand total|balance due|amount)\b/i;
const EXTRA = /\b(surcharge|service charge|tip|gratuity|delivery|booking fee|card fee|public holiday)\b/i;
const DISCOUNT = /\b(discount|promo|voucher|coupon|off)\b/i;

export function parseBillText(text: string): ParsedBill {
  const lines = text.split(/\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const items: ParsedBill['items'] = [];
  const extras: ParsedBill['extras'] = [];
  let total: number | null = null;
  let date: string | null = null;
  const merchant = lines.find((l) => /[a-z]{3}/i.test(l) && !/\d{3,}/.test(l)) ?? '';
  for (const line of lines) {
    if (!date) {
      const d = line.match(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b/);
      if (d) { let y = +d[3]; if (y < 100) y += 2000; const mo = +d[2], dd = +d[1]; if (mo <= 12 && dd <= 31) date = `${y}-${String(mo).padStart(2, '0')}-${String(dd).padStart(2, '0')}`; }
    }
    // a price at the end of the line, e.g. "Flat white 2 @ 4.50   9.00" or "Chips $5.00-"
    const m = line.match(/^(.*?)[\s:]*(-)?\$?\s?(\d{1,5}[.,]\d{2})\s*(-|cr)?\s*[a-z*#]?$/i);
    if (!m) continue;
    const name = m[1].replace(/[.\-_*#:]+$/, '').trim();
    let amount = toCents(m[3].replace(',', '.'));
    if (m[2] || m[4] || DISCOUNT.test(name)) amount = -Math.abs(amount);
    if (TOTAL.test(name) && !/sub/i.test(name)) { if (total === null || amount > total) total = amount; continue; }
    if (SKIP.test(name)) continue;
    if (EXTRA.test(name)) { extras.push({ name, amount }); continue; }
    if (!name || name.length < 2 || !/[a-z]/i.test(name)) continue;
    items.push({ name: name.replace(/^\d+\s*x\s*/i, (s) => s), amount });
  }
  return { merchant, date, items, total, extras, text };
}
