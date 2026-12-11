# SplitMate

Installable expense-sharing app (PWA) for phone and laptop: groups, equal/exact/percent/share/item splits, multiple payers, simplified debts, multi-currency, settle up with PayID, reminders, bill scanning, credit card statement import (highlighted rows are split), merchant rules, recurring expenses, charts, and CSV/PDF export.

- `npm run dev` – local dev server
- `npm test` – unit tests
- `npm run build` – production build into `dist/`

Sync uses Supabase. Run `supabase/setup.sql` once in the Supabase SQL editor. Deploys to GitHub Pages from `main` via `.github/workflows/deploy.yml`.
