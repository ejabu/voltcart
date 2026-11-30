# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

VoltCart is an electronics e-commerce store: catalog with size/color/storage variants, cart, checkout, orders and wishlist.

## Commands

```bash
npm run dev     # API + React app on http://localhost:5173 with hot reload (one process)
npm run build   # build the React app into dist/
npm start       # production mode: serves dist/ + /api on $PORT (passes --prod)
npm run smoke   # end-to-end API check; add a URL to test a deployment
```

- `dev`, `start` and `smoke` load `.env` via `node --env-file-if-exists`. `DATABASE_URL` (a Neon pooled connection string) is required; the server exits without it. See `.env.example`. Locally it must point at `voltcart_dev`; `PROD_DATABASE_URL` holds the production one for deploy scripts.
- There is no unit-test suite or linter. Verify changes with `npm run smoke` against the running dev server and `npm run build`. Extend `scripts/smoke.mjs` whenever a server rule changes.
- The write rate limiter (20 / 15 min per IP, in memory) also applies in dev. One smoke run uses ~12 writes, so a second run within 15 minutes gets 429s: restart `npm run dev` first.
- Don't run `vite` directly: the dev server is Vite in middleware mode inside Express, so the API only exists under `npm run dev`.

## Architecture

A single Node process serves both the JSON API and the SPA. Don't split it into separate frontend and backend services.

- `server/index.js` runs `migrate()` at startup, mounts `/api`, then either attaches Vite middleware (dev) or serves `dist/` with an SPA fallback (prod). Production mode also enables `helmet`, `trust proxy`, immutable `/assets` caching and graceful SIGTERM shutdown.
- `server/db.js` owns the Neon `Pool` (WebSocket transport, needed for interactive transactions) and the whole schema. `migrate()` is idempotent, runs on every boot, and seeds the catalog from `server/seed-products.js` only when `products` is empty. Make schema changes here.
- `server/api.js` holds all routes. The server is authoritative for money and stock: `POST /api/orders` accepts only `{ items: [{id, qty}], shipping, payment: {last4}, promoCode }`, merges duplicate lines, locks the variant rows `ORDER BY id FOR UPDATE`, checks stock, prices from the database with `calcTotals`, decrements stock and inserts the order and its lines, all in one transaction. Cancelling an order restores stock in a transaction.
- `src/config/domain.js` (`STORE`: limits, countries, payment flag) and `src/utils/pricing.js` (tax, shipping, free-shipping threshold, promo codes) are imported by both the React app and the server. Keep them free of browser-only APIs.
- `src/services/api.js` is the only place the frontend calls `fetch`. Pages use it through TanStack Query (`useQuery` / `useMutation`); never fetch in `useEffect`.
- Cart, wishlist and the applied promo code live in localStorage (`src/context/CartContext.jsx`, `WishlistContext.jsx`, `src/utils/usePromo.js`), keys prefixed `voltcart:`. The cart page and checkout refresh live price and stock via `GET /api/variants` (`src/utils/useCartLines.js`).
- No user accounts. Each browser sends an anonymous UUID as `X-Customer-Id`, and orders are scoped to it.
- No browser `alert`/`confirm`: destructive actions use a two-step button.

### Data model
- `products`: catalog entry (brand, category, emoji/color placeholder art, rating, `option_names` such as `["Color","Storage"]`).
- `product_variants`: one SKU per option combination, with its own `price`, optional `compare_at`, `stock` and `initial_stock`. Stock lives here, so locking variant rows serialises concurrent orders.
- `orders`: `status` placed | cancelled, `shipping`, `payment` (last 4 digits only) and `totals` as jsonb.
- `order_items`: `(order_id, line_no)` PK, UNIQUE `(order_id, variant_id)`. `product_name`, `variant_label`, `sku` and `unit_price` are snapshots; emoji and color are joined live.
- `numeric` columns are cast to `float8` in SELECTs so JSON has numbers.

## Deployment (Render)

- Live at https://voltcart-0sg9.onrender.com. Render service `srv-dc6qmmei0phs73fp1vdg` (Ohio region, next to Neon us-east-2). GitHub remote `https://github.com/ejabu/voltcart`, branch `main`. Production database `voltcart`, dev database `voltcart_dev`, same Neon project.
- Services created through the Render API don't redeploy on push until GitHub is connected in the Render dashboard. After pushing, trigger a deploy with the skill's `render.mjs deploy <service-id> --wait`.
- Don't set `NODE_ENV=production` on Render: `npm ci` would skip devDependencies and the Vite build would fail.
- `trust proxy` is 3 hops (client → Cloudflare → Render load balancer). If the hosting path changes, set `EXPOSE_IP_DEBUG=1`, compare `/api/debug/ip` with your public IP, set `TRUST_PROXY_HOPS`, then remove `EXPOSE_IP_DEBUG`.
- Smoke-test production with the production database for cleanup: `DATABASE_URL=$PROD_DATABASE_URL npm run smoke -- <live url>`.

## Things to be careful about

- Never point local `.env` `DATABASE_URL` at production: test orders would drain real stock.
- Payment is a demo form. Only `last4` reaches the server. Real payments must go through a hosted provider (e.g. Stripe Checkout).
- Seed edits apply only to an empty `products` table. On a seeded database, add a guarded data migration in `migrate()`.
