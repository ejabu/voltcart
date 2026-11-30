import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { pool, withTransaction, VARIANT_COLUMNS } from './db.js';
import { getSessionUser } from './auth.js';
import { STORE, variantLabel } from '../src/config/domain.js';
import { calcTotals, normalizePromo, PROMOS } from '../src/utils/pricing.js';

export const api = Router();

// Thrown for problems the visitor can fix; the message is shown in the UI.
class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

// Wraps async handlers so rejected promises reach the error middleware.
const route = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);

// Render's health check: confirms the process can reach the database.
api.get('/health', route(async (_req, res) => {
  await pool.query('SELECT 1');
  res.json({ ok: true });
}));

// Temporary diagnostic for measuring proxy hops after a hosting change.
// Set EXPOSE_IP_DEBUG=1, compare req.ip to your own public IP, adjust
// TRUST_PROXY_HOPS, then unset it. Off by default.
if (process.env.EXPOSE_IP_DEBUG === '1') {
  api.get('/debug/ip', (req, res) => res.json({ ip: req.ip, ips: req.ips, xff: req.get('x-forwarded-for') ?? null }));
}

// Generous for a real shopper, tight enough to stop scripted orders from
// draining stock. Keyed by client IP (see `trust proxy`).
const writeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many orders from this address. Please try again later.' },
});
const readLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 300,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many requests. Please slow down.' },
});
api.use(readLimiter);

// Every browser sends an anonymous id (src/services/api.js). Requiring this
// custom header also forces a CORS preflight on cross-site requests, which
// fails (no CORS is enabled), so cookie-authenticated writes can't be forged.
function customerId(req) {
  const id = req.get('x-customer-id') ?? '';
  if (!/^[a-zA-Z0-9-]{8,64}$/.test(id)) throw new HttpError(400, 'Missing or invalid customer id.');
  return id;
}

// Who is asking: the anonymous browser id plus the signed-in user, if any.
async function getViewer(req) {
  const customer = customerId(req);
  const user = await getSessionUser(req);
  return { customer, userId: user?.id ?? null };
}

// Orders a viewer may see and cancel. Signed in: their account's orders.
// Guest: this browser's orders that no account has claimed yet (so signing
// out on a shared computer hides the account's orders).
function ownerFilter(viewer, nextParam) {
  return viewer.userId
    ? { sql: `o.user_id = $${nextParam}`, params: [viewer.userId] }
    : { sql: `o.customer_id = $${nextParam} AND o.user_id IS NULL`, params: [viewer.customer] };
}

// ----------------------------------------------------------------- catalog

// Listing columns: price range and total stock are aggregated over the
// product's active variants.
const PRODUCT_LIST = `
  SELECT p.id, p.name, p.brand, p.category, p.description, p.emoji, p.color,
         p.rating::float8 AS rating, p.featured, p.features, p.option_names AS "optionNames",
         min(v.price)::float8 AS "minPrice", max(v.price)::float8 AS "maxPrice",
         max(v.compare_at)::float8 AS "compareAt",
         coalesce(sum(v.stock), 0)::int AS stock, count(v.id)::int AS "variantCount"
  FROM products p JOIN product_variants v ON v.product_id = p.id AND v.active`;

// Whitelisted sort orders; the query string is never interpolated.
const SORTS = {
  featured: 'p.featured DESC, p.rating DESC, p.id',
  'price-asc': '"minPrice" ASC, p.id',
  'price-desc': '"minPrice" DESC, p.id',
  rating: 'p.rating DESC, p.id',
  name: 'p.name ASC, p.id',
};

api.get('/categories', route(async (_req, res) => {
  const { rows } = await pool.query('SELECT DISTINCT category FROM products WHERE active ORDER BY category');
  res.json(rows.map((r) => r.category));
}));

api.get('/products', route(async (req, res) => {
  const { search = '', category = '', sort = 'featured' } = req.query;
  const where = ['p.active'];
  const params = [];
  const add = (sql, value) => {
    params.push(value);
    where.push(sql.replace('?', `$${params.length}`));
  };
  if (category) add('p.category = ?', String(category));
  const q = String(search).trim().slice(0, 100);
  // Escape LIKE wildcards so a search for "100%" means the literal text.
  if (q) add("(p.name || ' ' || p.brand || ' ' || p.category || ' ' || p.description) ILIKE ?", `%${q.replace(/[\\%_]/g, '\\$&')}%`);
  const order = SORTS[String(sort)] ?? SORTS.featured;

  const { rows } = await pool.query(
    `${PRODUCT_LIST} WHERE ${where.join(' AND ')} GROUP BY p.id ORDER BY ${order}`,
    params
  );
  res.json(rows);
}));

api.get('/products/:id', route(async (req, res) => {
  const { rows } = await pool.query(`${PRODUCT_LIST} WHERE p.active AND p.id = $1 GROUP BY p.id`, [req.params.id]);
  const product = rows[0];
  if (!product) throw new HttpError(404, 'Not found.');
  const { rows: variants } = await pool.query(
    `SELECT ${VARIANT_COLUMNS} FROM product_variants v WHERE v.product_id = $1 AND v.active ORDER BY v.position, v.id`,
    [product.id]
  );
  res.json({ ...product, variants });
}));

// Live price and stock for the variants in a cart (?ids=a,b,c). Unknown or
// inactive ids are simply absent from the result.
api.get('/variants', route(async (req, res) => {
  const ids = String(req.query.ids ?? '').split(',').map((s) => s.trim()).filter(Boolean).slice(0, 50);
  if (!ids.length) return res.json([]);
  const { rows } = await pool.query(
    `SELECT ${VARIANT_COLUMNS}, p.name AS "productName", p.emoji, p.color
     FROM product_variants v JOIN products p ON p.id = v.product_id
     WHERE v.id = ANY($1::text[]) AND v.active AND p.active`,
    [ids]
  );
  res.json(rows.map((v) => ({ ...v, label: variantLabel(v.options) })));
}));

// ------------------------------------------------------------------ orders

// Shape the client uses. emoji/color are display-only, so they come from
// the live product row; name, label, sku and price are purchase-time snapshots.
const ORDER_SELECT = `
  SELECT o.id, o.status, o.created_at AS "createdAt", o.cancelled_at AS "cancelledAt",
         o.shipping, o.payment, o.totals, o.promo_code AS "promoCode",
         (SELECT json_agg(json_build_object(
                   'lineNo', i.line_no, 'variantId', i.variant_id, 'productId', i.product_id,
                   'name', i.product_name, 'label', i.variant_label, 'sku', i.sku,
                   'unitPrice', i.unit_price::float8, 'qty', i.qty,
                   'emoji', p.emoji, 'color', p.color) ORDER BY i.line_no)
          FROM order_items i JOIN products p ON p.id = i.product_id
          WHERE i.order_id = o.id) AS items
  FROM orders o`;

api.get('/orders', route(async (req, res) => {
  const owner = ownerFilter(await getViewer(req), 1);
  const { rows } = await pool.query(
    `${ORDER_SELECT} WHERE ${owner.sql} ORDER BY o.created_at DESC LIMIT 100`,
    owner.params
  );
  res.json(rows);
}));

api.get('/orders/:id', route(async (req, res) => {
  const owner = ownerFilter(await getViewer(req), 2);
  const { rows } = await pool.query(`${ORDER_SELECT} WHERE o.id = $1 AND ${owner.sql}`, [req.params.id, ...owner.params]);
  if (!rows[0]) throw new HttpError(404, 'Not found.');
  res.json(rows[0]);
}));

// After signing in, attach this browser's guest orders to the account.
api.post('/account/claim-orders', writeLimiter, route(async (req, res) => {
  const viewer = await getViewer(req);
  if (!viewer.userId) throw new HttpError(401, 'Please sign in.');
  const { rowCount } = await pool.query(
    'UPDATE orders SET user_id = $1 WHERE customer_id = $2 AND user_id IS NULL',
    [viewer.userId, viewer.customer]
  );
  res.json({ claimed: rowCount });
}));

function parseOrderInput(body) {
  const { items, shipping, payment, promoCode } = body ?? {};
  if (!Array.isArray(items) || items.length === 0) throw new HttpError(400, 'Your cart is empty.');

  // Only ids and quantities are read from the client. Duplicate lines for
  // the same variant are merged.
  const merged = new Map();
  for (const item of items) {
    const id = typeof item?.id === 'string' ? item.id : '';
    const qty = Number(item?.qty);
    if (!id || !Number.isInteger(qty) || qty < 1) throw new HttpError(400, 'Invalid cart item.');
    merged.set(id, (merged.get(id) ?? 0) + qty);
  }
  if (merged.size > STORE.maxLines) throw new HttpError(400, `Orders can have at most ${STORE.maxLines} different items.`);
  for (const qty of merged.values()) {
    if (qty > STORE.maxQtyPerLine) throw new HttpError(400, `You can order at most ${STORE.maxQtyPerLine} of each item.`);
  }

  const str = (v, max = 120) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const ship = {
    name: str(shipping?.name),
    email: str(shipping?.email),
    phone: str(shipping?.phone, 30),
    address1: str(shipping?.address1, 200),
    address2: str(shipping?.address2, 200),
    city: str(shipping?.city),
    region: str(shipping?.region),
    postalCode: str(shipping?.postalCode, 20),
    country: str(shipping?.country, 2).toUpperCase(),
  };
  if (!ship.name || !/^\S+@\S+\.\S+$/.test(ship.email)) throw new HttpError(400, 'Please enter your name and a valid email.');
  if (!ship.address1 || !ship.city || !ship.postalCode) throw new HttpError(400, 'Please complete your shipping address.');
  if (!STORE.countries[ship.country]) throw new HttpError(400, 'We do not ship to that country yet.');
  if (ship.phone && !/^[+\d][\d\s().-]{6,}$/.test(ship.phone)) throw new HttpError(400, 'Please enter a valid phone number.');

  // Only the last four digits are ever accepted or stored. Real payments
  // belong in a hosted provider (e.g. Stripe Checkout), never this form.
  let pay = {};
  if (STORE.requirePayment) {
    const last4 = String(payment?.last4 ?? '');
    if (!/^\d{4}$/.test(last4)) throw new HttpError(400, 'Invalid payment details.');
    pay = { last4 };
  }

  const code = normalizePromo(promoCode);
  return {
    lines: [...merged].map(([id, qty]) => ({ id, qty })),
    shipping: ship,
    payment: pay,
    promoCode: PROMOS[code] ? code : null,
  };
}

api.post('/orders', writeLimiter, route(async (req, res) => {
  const viewer = await getViewer(req);
  const input = parseOrderInput(req.body);

  const order = await withTransaction(async (db) => {
    // Lock the variant rows in a consistent order (avoids deadlocks between
    // two carts with the same items). Concurrent orders for the same
    // variant queue here, so the stock check below can't race.
    const { rows: variants } = await db.query(
      `SELECT ${VARIANT_COLUMNS}, p.name AS "productName"
       FROM product_variants v JOIN products p ON p.id = v.product_id
       WHERE v.id = ANY($1::text[]) AND v.active AND p.active
       ORDER BY v.id
       FOR UPDATE OF v`,
      [input.lines.map((l) => l.id)]
    );
    const byId = new Map(variants.map((v) => [v.id, v]));

    const missing = input.lines.filter((l) => !byId.has(l.id)).map((l) => l.id);
    if (missing.length) throw new HttpError(409, 'Some items in your cart are no longer available.', { missing });
    const short = input.lines
      .filter((l) => byId.get(l.id).stock < l.qty)
      .map((l) => ({ id: l.id, available: byId.get(l.id).stock }));
    if (short.length) {
      const names = short.map((s) => `${byId.get(s.id).productName} (${variantLabel(byId.get(s.id).options)})`);
      throw new HttpError(409, `Not enough stock for: ${names.join(', ')}.`, { short });
    }

    // Prices come from the database, never from the client.
    const lines = input.lines.map((l) => ({ ...l, v: byId.get(l.id) }));
    const totals = calcTotals(lines.map((l) => ({ price: l.v.price, qty: l.qty })), input.promoCode);

    await db.query(
      `UPDATE product_variants v SET stock = v.stock - x.qty
       FROM jsonb_to_recordset($1::jsonb) AS x(id text, qty int)
       WHERE v.id = x.id`,
      [JSON.stringify(input.lines)]
    );

    const id = 'VC-' + randomBytes(5).toString('hex').toUpperCase();
    await db.query(
      `INSERT INTO orders (id, customer_id, user_id, shipping, payment, totals, promo_code)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [id, viewer.customer, viewer.userId, input.shipping, input.payment, totals, input.promoCode]
    );
    await db.query(
      `INSERT INTO order_items (order_id, line_no, variant_id, product_id, product_name, variant_label, sku, unit_price, qty)
       SELECT $1, x.line_no, x.variant_id, x.product_id, x.product_name, x.variant_label, x.sku, x.unit_price, x.qty
       FROM jsonb_to_recordset($2::jsonb) AS x(
         line_no int, variant_id text, product_id text, product_name text,
         variant_label text, sku text, unit_price numeric, qty int)`,
      [id, JSON.stringify(lines.map((l, i) => ({
        line_no: i + 1,
        variant_id: l.v.id,
        product_id: l.v.productId,
        product_name: l.v.productName,
        variant_label: variantLabel(l.v.options),
        sku: l.v.sku,
        unit_price: l.v.price,
        qty: l.qty,
      })))]
    );
    const { rows } = await db.query(`${ORDER_SELECT} WHERE o.id = $1`, [id]);
    return rows[0];
  });

  res.status(201).json(order);
}));

// Cancelling puts the units back in stock. Orders have no fulfilment
// status yet, so any placed order can be cancelled.
api.post('/orders/:id/cancel', writeLimiter, route(async (req, res) => {
  const owner = ownerFilter(await getViewer(req), 2);
  await withTransaction(async (db) => {
    const { rows } = await db.query(
      `SELECT o.status FROM orders o WHERE o.id = $1 AND ${owner.sql} FOR UPDATE`,
      [req.params.id, ...owner.params]
    );
    if (!rows[0]) throw new HttpError(404, 'Not found.');
    if (rows[0].status !== 'placed') throw new HttpError(409, 'This order is already cancelled.');
    await db.query("UPDATE orders SET status = 'cancelled', cancelled_at = now() WHERE id = $1", [req.params.id]);
    // Lock in the same id order as order creation to avoid deadlocks.
    await db.query(
      `SELECT 1 FROM product_variants
       WHERE id IN (SELECT variant_id FROM order_items WHERE order_id = $1)
       ORDER BY id FOR UPDATE`,
      [req.params.id]
    );
    await db.query(
      `UPDATE product_variants v SET stock = v.stock + i.qty
       FROM order_items i
       WHERE i.order_id = $1 AND v.id = i.variant_id`,
      [req.params.id]
    );
  });
  const { rows } = await pool.query(`${ORDER_SELECT} WHERE o.id = $1`, [req.params.id]);
  res.json(rows[0]);
}));

// --------------------------------------------------------------------- errors

api.use((_req, _res, next) => next(new HttpError(404, 'Not found.')));

// eslint-disable-next-line no-unused-vars
api.use((err, _req, res, _next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, ...(err.details ?? {}) });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON.' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
});
