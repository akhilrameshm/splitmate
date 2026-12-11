import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';
import { runRecurring, subscribe, takeDirty } from './store';
import { initSync, schedulePush } from './sync';

runRecurring();
initSync();
subscribe(() => { if (takeDirty().length) schedulePush(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') runRecurring(); });

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
