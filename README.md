# VoltCart ⚡

Electronics e-commerce store: **React + Vite** front end and a **Node.js + Express** API backed by **Neon serverless Postgres**, served from one Node process.

## Run it

1. Create a Neon database and copy its **pooled** connection string (host contains `-pooler`). Use a separate dev database for local work.
2. `cp .env.example .env`, paste it into `DATABASE_URL`, and set `BETTER_AUTH_SECRET` to the output of `openssl rand -base64 32`.
3. Then:

```bash
npm install
npm run dev      # http://localhost:5173 (API + app, hot reload)
npm run smoke    # end-to-end API check against the running dev server
```

Tables are created and the catalog is seeded automatically on first start. Requires Node 22+.

## Deploy (Render)

`render.yaml` describes one Node web service in the Ohio region, next to a Neon database in AWS us-east-2.

1. Push this repo to GitHub.
2. In Render: **New → Blueprint**, select the repo, and enter `DATABASE_URL`, `BETTER_AUTH_SECRET` (a new random value) and `BETTER_AUTH_URL` (the service's public URL) when prompted.
3. Render runs `npm ci && npm run build`, then `npm start`, and checks `/api/health`.
4. `DATABASE_URL=<prod url> npm run smoke -- https://<your-service>.onrender.com`

To run production mode locally: `npm run build && npm start`.

## What you can test

- **Browse** 12 gadgets across Audio, Phones, Power, Wearables, Computer Accessories and Smart Home. Filter by category, search, sort by price or rating (all in the URL).
- **Variants**: pick color, storage, size, band, switch, wattage or pack. Each combination has its own price and stock; sold-out combinations are struck through, low stock shows "Only N left".
- **Cart**: quantities (max 10 per item), live price and stock refresh, out-of-stock lines block checkout.
- **Checkout**: shipping address and a demo card form (only the last four digits reach the server; use 4242 4242 4242 4242). Promo codes `WELCOME10` (10% off) and `FREESHIP`. Shipping is free over $99.
- **Orders**: order history for this browser; cancel an order (two-step) to put its items back in stock.
- **Wishlist**: heart any product to save it.
- **Accounts** (Better Auth): sign up, sign in ("keep me signed in" or browser-session only), sign out. Guest checkout still works; signing in moves this browser's guest orders into the account, so they show on every device.
- **Sessions**: Account page lists every signed-in device (browser, OS, IP, expiry). Sign out one device or all others; changing the password can sign out everywhere else. Sessions last 7 days and renew daily while used.
- **Password reset**: "Forgot password?" → link (printed in the dev server console; no email provider yet) → new password, which signs out every device.

## Structure

```
server/
  index.js            Express entry: /api + the app (Vite middleware in dev, dist/ in prod)
  api.js              REST routes; stock and order rules, order ownership
  auth.js             Better Auth config (email/password, sessions, reset)
  db.js               Neon pool, schema migration, seeding
  seed-products.js    initial catalog with variants
scripts/smoke.mjs     end-to-end API check (local or deployed)
src/
  config/domain.js    store limits and countries (shared with the server)
  utils/pricing.js    totals, shipping, tax, promo codes (shared with the server)
  services/api.js     the only fetch client for /api (used via TanStack Query)
  services/auth.js    the only Better Auth client wrapper
  services/storage.js namespaced localStorage helpers
  context/            cart, wishlist, toasts
  components/ pages/  UI
```

## API

| Method | Path | Notes |
|---|---|---|
| GET | `/api/categories` | |
| GET | `/api/products` | `search`, `category`, `sort` (`featured`, `price-asc`, `price-desc`, `rating`, `name`) |
| GET | `/api/products/:id` | product with `variants` |
| GET | `/api/variants?ids=a,b` | live price and stock for cart lines |
| GET | `/api/orders` | orders for the calling browser (`X-Customer-Id`) |
| GET | `/api/orders/:id` | |
| POST | `/api/orders` | `{ items:[{id, qty}], shipping, payment:{last4}, promoCode }` |
| POST | `/api/orders/:id/cancel` | restores stock |
| POST | `/api/account/claim-orders` | signed in: attach this browser's guest orders to the account |
| * | `/api/auth/*` | Better Auth: `sign-up/email`, `sign-in/email`, `sign-out`, `get-session`, `list-sessions`, `revoke-session`, `revoke-other-sessions`, `change-password`, `update-user`, `request-password-reset`, `reset-password` |
| GET | `/api/health` | health check (pings the database) |

The server re-reads prices, checks stock while holding row locks on the variants, and computes totals itself, so two shoppers can't buy the last unit and client-side prices aren't trusted. Production mode adds helmet security headers and per-IP rate limits (20 writes / 15 min, 300 requests / min).
