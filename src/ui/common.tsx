import { useEffect, useState, type ReactNode } from 'react';
import { getData, getSettings, list, personName } from '../store';
import { money } from '../logic';

export function useRoute() {
  const [h, setH] = useState(location.hash.slice(1) || '/');
  useEffect(() => {
    const f = () => { setH(location.hash.slice(1) || '/'); window.scrollTo(0, 0); };
    addEventListener('hashchange', f);
    return () => removeEventListener('hashchange', f);
  }, []);
  const [path, qs] = h.split('?');
  return { parts: path.split('/').filter(Boolean), query: new URLSearchParams(qs) };
}

export const go = (to: string) => { location.hash = to; };
export const back = (fallback = '/') => { if (history.length > 1) history.back(); else go(fallback); };

const COLORS = ['#0ea5e9', '#f97316', '#10b981', '#a855f7', '#ef4444', '#eab308', '#14b8a6', '#ec4899', '#6366f1', '#84cc16'];
export function colorFor(id: string) { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0; return COLORS[h % COLORS.length]; }

export function Avatar({ id, size = 36 }: { id: string; size?: number }) {
  const name = getData().people[id]?.name ?? '?';
  return <span className="avatar" style={{ width: size, height: size, background: colorFor(id), fontSize: size * 0.42 }}>{name.trim()[0]?.toUpperCase() ?? '?'}</span>;
}

export function Header({ title, onBack, right }: { title: ReactNode; onBack?: () => void; right?: ReactNode }) {
  return (
    <header className="topbar">
      {onBack ? <button className="icon" onClick={onBack} aria-label="Back">‹</button> : <span className="logo">◐</span>}
      <h1>{title}</h1>
      <div className="right">{right}</div>
    </header>
  );
}

export function Amount({ cents, currency, plain }: { cents: number; currency?: string; plain?: boolean }) {
  const cur = currency ?? getSettings().homeCurrency;
  if (plain) return <span>{money(cents, cur)}</span>;
  return <span className={cents > 0 ? 'pos' : cents < 0 ? 'neg' : 'zero'}>{money(cents, cur)}</span>;
}

export function balanceText(cents: number, who: string) {
  if (Math.abs(cents) < 1) return 'settled up';
  return cents > 0 ? `${who === 'You' ? 'you are' : who + ' is'} owed` : `${who === 'You' ? 'you owe' : who + ' owes'}`;
}

export function PeoplePicker({ ids, value, onChange, multi = true }: { ids?: string[]; value: string[]; onChange: (v: string[]) => void; multi?: boolean }) {
  const people = ids ?? list('people').map((p) => p.id);
  return (
    <div className="chips">
      {multi && people.length > 2 && (
        <button type="button" className={`chip ${value.length === people.length ? 'on' : ''}`} onClick={() => onChange(value.length === people.length ? [] : people)}>All</button>
      )}
      {people.map((id) => {
        const on = value.includes(id);
        return (
          <button type="button" key={id} className={`chip ${on ? 'on' : ''}`}
            onClick={() => onChange(multi ? (on ? value.filter((v) => v !== id) : [...value, id]) : [id])}>
            {personName(id)}
          </button>
        );
      })}
    </div>
  );
}

export function Empty({ icon, children }: { icon: string; children: ReactNode }) {
  return <div className="empty"><div className="big">{icon}</div>{children}</div>;
}

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  if (!open) return null;
  return (
    <div className="sheet-bg" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head"><b>{title}</b><button className="icon" onClick={onClose}>✕</button></div>
        {children}
      </div>
    </div>
  );
}

export function toast(msg: string) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.classList.add('show'), 10);
  setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 300); }, 2600);
}
