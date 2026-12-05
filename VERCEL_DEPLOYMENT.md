# Vercel deployment

The storefront builds with `npm run build` into `dist`. Vercel serves the static site and deploys the Node.js functions in `api/`.

## Configure Supabase

Run [`supabase/migrations/20261205000000_yoco_orders.sql`](./supabase/migrations/20261205000000_yoco_orders.sql) in the Supabase SQL Editor. The table has row-level security enabled and no public policies; the payment functions use the server-only service role key.

## Configure Vercel

Set these project environment variables for the environments you intend to use:

- `YOCO_SECRET_KEY` — Yoco secret API key.
- `YOCO_WEBHOOK_SECRET` — signing secret for the Yoco webhook.
- `SUPABASE_URL` — Supabase project URL.
- `SUPABASE_SECRET_KEY` — server-only Supabase secret/service-role key. `SUPABASE_SERVICE_ROLE_KEY` is accepted as a fallback. Never expose either key as a `VITE_` variable.
- `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` — the existing browser-side Supabase settings, if needed by other site features.

Register `https://YOUR_DOMAIN/api/yoco-webhook` as the Yoco webhook URL. Yoco's payment-success event updates the corresponding `yoco_orders` row to `paid` only after signature, amount, and currency checks pass.

Checkout begins at `POST /api/create-checkout`. The server validates product variants and prices against the shared catalog; it does not trust prices supplied by the browser.
