import { useState } from 'react';
import { put, setSettings } from '../store';
import { uid } from '../logic';
import { getStatus } from '../sync';
import { go, toast } from './common';

export function Onboarding({ linkOnly }: { linkOnly?: boolean }) {
  const [name, setName] = useState('');
  const [partner, setPartner] = useState('');
  const start = () => {
    if (!name.trim()) return toast('Enter your name');
    const s = getStatus();
    const me = put('people', { id: uid(), name: name.trim(), userId: s.session?.user.id, email: s.session?.user.email });
    setSettings({ meId: me.id });
    if (!linkOnly && partner.trim()) {
      const p = put('people', { id: uid(), name: partner.trim() });
      const g = put('groups', { id: uid(), name: 'Home', emoji: '❤️', memberIds: [me.id, p.id], simplify: true });
      setSettings({ lastImportSplitWith: [p.id], lastImportGroupId: g.id });
    }
    go('/');
  };
  return (
    <div className="onboard">
      <div className="big">◐</div>
      <h1>{linkOnly ? 'Add yourself' : 'Welcome to SplitMate'}</h1>
      <p className="muted">Split bills with your partner and friends, scan receipts, and import card statements.</p>
      <div className="form">
        <label>Your name<input autoFocus value={name} onChange={(e) => setName(e.target.value)} /></label>
        {!linkOnly && <label>Partner’s name (optional – makes a “Home” group for you two)<input value={partner} onChange={(e) => setPartner(e.target.value)} /></label>}
        <button className="btn wide" onClick={start}>Get started</button>
        {!linkOnly && <button className="link" onClick={() => go('/sync?join=1')}>I was invited – join with a code</button>}
      </div>
    </div>
  );
}
