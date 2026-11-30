# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

VoltCart is an electronics e-commerce store: catalog with size/color/storage variants, cart, checkout, orders, wishlist, and email/password accounts with session management (Better Auth).

## Commands

```bash
npm run dev     # API + React app on http://localhost:5173 with hot reload (one process)
npm run build   # build the React app into dist/
npm start       # production mode: serves dist/ + /api on $PORT (passes --prod)
npm run smoke   # end-to-end API check; add a URL to test a deployment
```

- `dev`, `start` and `smoke` load `.env` via `node --env-file-if-exists`. Required: `DATABASE_URL` (Neon pooled connection string) and `BETTER_AUTH_SECRET` (32+ random chars); the server exits without them. `BETTER_AUTH_URL` is the public origin (defaults to http://localhost:5173), `BETTER_AUTH_TRUSTED_ORIGINS` adds more (comma separated, e.g. the local prod build on :5174). See `.env.example`. Locally `DATABASE_URL` must point at `voltcart_dev`; `PROD_DATABASE_URL` holds the production one for deploy scripts.
- There is no unit-test suite or linter. Verify changes with `npm run smoke` against the running dev server and `npm run build`. Extend `scripts/smoke.mjs` whenever a server rule changes.
- The rate limiters (20 store writes and 30 auth POSTs per 15 min per IP, in memory) also apply in dev. One smoke run uses ~15 writes, so a second run within 15 minutes gets 429s: restart `npm run dev` first.
- In dev, password-reset links are printed to the server console (no email provider is configured).
- Don't run `vite` directly: the dev server is Vite in middleware mode inside Express, so the API only exists under `npm run dev`.

## Architecture

A single Node process serves both the JSON API and the SPA. Don't split it into separate frontend and backend services.

- `server/index.js` runs `migrate(auth.options)` at startup, mounts Better Auth at `/api/auth/*` (before `express.json()`, it needs the raw body), then `/api`, then either Vite middleware (dev) or `dist/` with an SPA fallback (prod). Production mode also enables `helmet`, `trust proxy`, immutable `/assets` caching and graceful SIGTERM shutdown.
- `server/db.js` owns the Neon `Pool` (WebSocket transport, needed for interactive transactions) and the whole schema. `migrate()` is idempotent and runs on every boot: Better Auth's `getMigrations().runMigrations()` creates/extends its tables first, then the store tables, then the catalog seed (only when `products` is empty). Make schema changes here.
- `server/auth.js` is the Better Auth config: email + password (8–128 chars), database sessions in an httpOnly `voltcart.session_token` cookie (7 days, renewed daily while active, no cookie cache so revocation is immediate), password reset (link logged in dev, never in prod). Better Auth's own rate limiter is off; an express-rate-limit keyed on the proxy-aware `req.ip` guards `/api/auth` POSTs, and `req.ip` is passed to Better Auth in `x-voltcart-client-ip` so sessions record the real IP. `getSessionUser(req)` reads the session for store routes.
- `server/api.js` holds all routes. The server is authoritative for money and stock: `POST /api/orders` accepts only `{ items: [{id, qty}], shipping, payment: {last4}, promoCode }`, merges duplicate lines, locks the variant rows `ORDER BY id FOR UPDATE`, checks stock, prices from the database with `calcTotals`, decrements stock and inserts the order and its lines, all in one transaction. Cancelling an order restores stock in a transaction.
- `src/config/domain.js` (`STORE`: limits, countries, payment flag) and `src/utils/pricing.js` (tax, shipping, free-shipping threshold, promo codes) are imported by both the React app and the server. Keep them free of browser-only APIs.
- `src/services/api.js` (store API) and `src/services/auth.js` (Better Auth client) are the only network code in the frontend. Pages use them through TanStack Query (`useQuery` / `useMutation`); never fetch in `useEffect`. The session is the `['session']` query (`src/utils/useSession.js`); `useAuthTransitions()` claims guest orders and resets order caches on sign-in/out. `safeNext()` keeps `?next=` redirects in-app.
- Cart, wishlist and the applied promo code live in localStorage (`src/context/CartContext.jsx`, `WishlistContext.jsx`, `src/utils/usePromo.js`), keys prefixed `voltcart:`. The cart page and checkout refresh live price and stock via `GET /api/variants` (`src/utils/useCartLines.js`).
- Ownership: every browser sends an anonymous UUID as `X-Customer-Id` (required on all store routes; the custom header also blocks cross-site forged writes, since no CORS is enabled). Signed-in viewers own orders by `orders.user_id`; guests own orders with their `customer_id` and `user_id IS NULL` (`ownerFilter()` in api.js). After sign-in/up the client calls `POST /api/account/claim-orders` to attach the browser's guest orders to the account. Guest checkout stays allowed.
- No browser `alert`/`confirm`: destructive actions use a two-step button.

### Data model
- `products`: catalog entry (brand, category, emoji/color placeholder art, rating, `option_names` such as `["Color","Storage"]`).
- `product_variants`: one SKU per option combination, with its own `price`, optional `compare_at`, `stock` and `initial_stock`. Stock lives here, so locking variant rows serialises concurrent orders.
- `orders`: `status` placed | cancelled, `customer_id`, nullable `user_id` → `"user"(id)` ON DELETE SET NULL, `shipping`, `payment` (last 4 digits only) and `totals` as jsonb.
- Better Auth tables (managed by its migrator, camelCase columns): `"user"`, `session` (token, expiresAt, ipAddress, userAgent), `account` (hashed password), `verification` (reset tokens). `session`/`account` cascade on user delete.
- `order_items`: `(order_id, line_no)` PK, UNIQUE `(order_id, variant_id)`. `product_name`, `variant_label`, `sku` and `unit_price` are snapshots; emoji and color are joined live.
- `numeric` columns are cast to `float8` in SELECTs so JSON has numbers.

## Deployment (Render)

- Live at https://voltcart-0sg9.onrender.com. Render service `srv-dc6qmmei0phs73fp1vdg` (Ohio region, next to Neon us-east-2). GitHub remote `https://github.com/ejabu/voltcart`, branch `main`. Production database `voltcart`, dev database `voltcart_dev`, same Neon project.
- Pushing to `main` auto-deploys (observed on 2026-11-30). A manual deploy triggered right after a push gets cancelled by the auto-deploy, so after pushing just wait for the latest deploy (`render.mjs status <service-id>`). Push only when env vars the new code needs are already set on Render.
- Don't set `NODE_ENV=production` on Render: `npm ci` would skip devDependencies and the Vite build would fail.
- `trust proxy` is 3 hops (client → Cloudflare → Render load balancer). If the hosting path changes, set `EXPOSE_IP_DEBUG=1`, compare `/api/debug/ip` with your public IP, set `TRUST_PROXY_HOPS`, then remove `EXPOSE_IP_DEBUG`.
- Smoke-test production with the production database for cleanup: `DATABASE_URL=$PROD_DATABASE_URL npm run smoke -- <live url>`.

## Things to be careful about

- Never point local `.env` `DATABASE_URL` at production: test orders would drain real stock.
- Payment is a demo form. Only `last4` reaches the server. Real payments must go through a hosted provider (e.g. Stripe Checkout).
- Seed edits apply only to an empty `products` table. On a seeded database, add a guarded data migration in `migrate()`.
- Render needs `BETTER_AUTH_SECRET` (its own value, not the local one) and `BETTER_AUTH_URL` set to the live URL, or the server exits at boot / rejects sign-ins as an untrusted origin.
- Password reset in production needs an email provider wired into `sendResetPassword` in `server/auth.js`; until then it silently does nothing for users. Email verification is not enabled.
