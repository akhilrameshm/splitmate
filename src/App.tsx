import { useEffect } from 'react';
import { useStore } from './store';
import { go, useRoute } from './ui/common';
import { Home } from './ui/Home';
import { Activity } from './ui/Activity';
import { ExpenseForm } from './ui/ExpenseForm';
import { GroupEdit, GroupView, Groups } from './ui/Groups';
import { FriendView, People, PersonEdit, Settle } from './ui/Friend';
import { Scan } from './ui/Scan';
import { Import } from './ui/Import';
import { Insights } from './ui/Insights';
import { More, RecurringPage, Rules, SyncPage } from './ui/More';
import { Onboarding } from './ui/Onboarding';

export default function App() {
  const { settings, data } = useStore();
  const { parts, query } = useRoute();
  const [p0, p1] = parts;
  const hasMe = !!(settings.meId && data.people[settings.meId]);

  useEffect(() => { if (!hasMe && p0 && p0 !== 'sync' && p0 !== 'onboard') go('/'); }, [hasMe, p0]);

  if (!hasMe) {
    if (p0 === 'sync') return <main><SyncPage /></main>;
    return <main><Onboarding linkOnly={query.has('link')} /></main>;
  }

  let page;
  switch (p0) {
    case undefined: page = <Home />; break;
    case 'activity': page = <Activity />; break;
    case 'add': page = <ExpenseForm key={'add' + query.toString()} query={query} />; break;
    case 'expense': page = <ExpenseForm key={p1} id={p1} query={query} />; break;
    case 'groups': page = <Groups />; break;
    case 'group': page = <GroupView id={p1} />; break;
    case 'group-edit': page = <GroupEdit key={p1 ?? 'new'} id={p1} />; break;
    case 'friend': page = <FriendView id={p1} />; break;
    case 'people': page = <People />; break;
    case 'person': page = <PersonEdit key={p1 ?? 'new'} id={p1} />; break;
    case 'settle': page = <Settle key={query.toString()} query={query} />; break;
    case 'scan': page = <Scan query={query} />; break;
    case 'import': page = <Import query={query} />; break;
    case 'insights': page = <Insights />; break;
    case 'more': page = <More />; break;
    case 'sync': page = <SyncPage />; break;
    case 'rules': page = <Rules />; break;
    case 'recurring': page = <RecurringPage />; break;
    case 'onboard': page = <Onboarding linkOnly />; break;
    default: page = <Home />;
  }
  const tab = (to: string, icon: string, label: string, match: string[]) => (
    <button className={match.includes(p0 ?? '') ? 'on' : ''} onClick={() => go(to)}><span>{icon}</span>{label}</button>
  );
  const fullScreen = ['add', 'expense', 'settle', 'scan', 'import', 'group-edit', 'person'].includes(p0 ?? '');
  return (
    <>
      <main className={fullScreen ? 'full' : ''}>{page}</main>
      {!fullScreen && (
        <nav className="tabs">
          {tab('/', '🏠', 'Home', ['', 'friend'])}
          {tab('/groups', '👥', 'Groups', ['groups', 'group'])}
          <button className="fab" onClick={() => go('/add')} aria-label="Add expense">＋</button>
          {tab('/activity', '🧾', 'Activity', ['activity'])}
          {tab('/more', '☰', 'More', ['more', 'people', 'rules', 'recurring', 'insights', 'sync'])}
        </nav>
      )}
    </>
  );
}
