// End-to-end check of the running API. There is no unit-test suite; this
// is the verification step after every change and every deploy.
//
//   npm run smoke                                       # http://localhost:5173
//   npm run smoke -- http://localhost:5174 --prod       # local production build
//   DATABASE_URL=<prod url> npm run smoke -- https://your-app.onrender.com
//
// It places real orders with customer ids starting "smoke-", fires parallel
// orders for all remaining units of one variant to prove the server can't
// oversell, cancels what it ordered (which restores stock) and, when
// DATABASE_URL points at the same database, deletes its rows. It also signs
// up a smoke-…@example.com user and exercises sessions. It uses about 15 of
// the 20 store writes and 8 of the 30 auth POSTs per 15 minutes the rate
// limiters allow per IP, so restart the server before a second local run.
import { calcTotals } from '../src/utils/pricing.js';
import { STORE } from '../src/config/domain.js';

const base = (process.argv.slice(2).find((a) => a.startsWith('http')) ?? 'http://localhost:5173').replace(/\/$/, '');
const isRemote = !/localhost|127\.0\.0\.1/.test(base);
const run = `smoke-${Date.now().toString(36)}`;
let failures = 0;

function check(ok, label, detail = '') {
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${label}${!ok && detail !== '' ? `  -> ${detail}` : ''}`);
  if (!ok) failures++;
}

async function call(path, { method = 'GET', body, customer = `${run}-a`, raw, cookie, origin } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: {
      'X-Customer-Id': customer,
      ...(body !== undefined || raw ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...(origin ? { Origin: origin } : {}),
    },
    body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  // "name=value; name2=value2" from Set-Cookie, ready to send back.
  const cookies = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  return { status: res.status, json, text, headers: res.headers, cookies };
}

// Better Auth endpoints, sent from the app's own origin like the browser does.
const authCall = (path, opts = {}) => call('/api/auth' + path, { origin: base, method: opts.body ? 'POST' : 'GET', ...opts });

const shipping = {
  name: 'Smoke Test', email: 'smoke@example.com', phone: '+1 555 0100',
  address1: '1 Test Street', city: 'Columbus', region: 'OH', postalCode: '43004', country: 'US',
};
const orderBody = (items, extra = {}) => ({ items, shipping, payment: { last4: '4242' }, ...extra });
const getProduct = async (id) => (await call(`/api/products/${id}`)).json;

console.log(`Smoke test against ${base} (customer prefix ${run})\n`);

// ------------------------------------------------------------------ basics
const health = await call('/api/health');
check(health.status === 200 && health.json?.ok, 'GET /api/health');
const unknown = await call('/api/does-not-exist');
check(unknown.status === 404 && unknown.json?.error, 'unknown /api route -> JSON 404', unknown.status);
const badJson = await call('/api/orders', { method: 'POST', raw: '{not json' });
check(badJson.status === 400, 'malformed JSON -> 400', badJson.status);
const badCustomer = await call('/api/orders', { customer: 'x' });
check(badCustomer.status === 400, 'missing customer id -> 400', badCustomer.status);

// ----------------------------------------------------------------- catalog
const { json: products } = await call('/api/products');
check(Array.isArray(products) && products.length > 0, 'GET /api/products returns products');
if (!products?.length) process.exit(1);
const { json: categories } = await call('/api/categories');
check(Array.isArray(categories) && categories.length > 0, 'GET /api/categories');
const byCat = await call(`/api/products?category=${encodeURIComponent(categories[0])}`);
check(byCat.json?.length > 0 && byCat.json.every((p) => p.category === categories[0]), 'category filter');
const asc = (await call('/api/products?sort=price-asc')).json ?? [];
check(asc.every((p, i) => i === 0 || asc[i - 1].minPrice <= p.minPrice), 'sort=price-asc is ascending');
// Raw SQL in the sort param must be ignored. (Render's Cloudflare WAF 403s
// anything containing "DROP TABLE" before it reaches the app.)
const evilSort = await call(`/api/products?sort=${encodeURIComponent('p.price desc, (select 1)')}`);
check(evilSort.status === 200 && evilSort.json?.length === products.length, 'unknown sort falls back safely');
// No catalog text contains "_", so an unescaped wildcard would match everything.
const wildcard = await call('/api/products?search=_');
check(wildcard.status === 200 && wildcard.json?.length === 0, 'search "_" is literal, not a wildcard', wildcard.json?.length);
const missing = await call('/api/products/nope-404');
check(missing.status === 404, 'unknown product -> 404');

const details = await Promise.all(products.map((p) => getProduct(p.id)));
check(details.every((d) => Array.isArray(d?.variants) && d.variants.length > 0), 'every product has variants');
const variants = details.flatMap((d) => d.variants.map((v) => ({ ...v, productName: d.name })));
const live = await call(`/api/variants?ids=${variants.slice(0, 3).map((v) => v.id).join(',')},nope`);
check(live.json?.length === 3 && live.json.every((v) => typeof v.price === 'number'), 'GET /api/variants returns live price + stock');

// Scarce variant: few enough units that one order can take them all.
const scarce = variants.filter((v) => v.stock > 0 && v.stock <= STORE.maxQtyPerLine).sort((a, b) => a.stock - b.stock)[0];
// Plentiful variant for the duplicate-line check.
const plenty = variants.filter((v) => v.stock >= 4 && v.id !== scarce?.id).sort((a, b) => b.stock - a.stock)[0];
check(!!scarce && !!plenty, 'found a scarce and a plentiful variant');
if (!scarce || !plenty) process.exit(1);
console.log(`       scarce ${scarce.id} (stock ${scarce.stock}), plentiful ${plenty.id} (stock ${plenty.stock})`);

// -------------------------------------------------------------- validation
const tooMany = await call('/api/orders', { method: 'POST', body: orderBody([{ id: plenty.id, qty: STORE.maxQtyPerLine + 1 }]) });
check(tooMany.status === 400, `qty over ${STORE.maxQtyPerLine} -> 400`, tooMany.status);
const badCountry = await call('/api/orders', { method: 'POST', body: { ...orderBody([{ id: plenty.id, qty: 1 }]), shipping: { ...shipping, country: 'ZZ' } } });
check(badCountry.status === 400, 'unsupported country -> 400', badCountry.status);
const ghost = await call('/api/orders', { method: 'POST', body: orderBody([{ id: 'nope-variant', qty: 1 }]) });
check(ghost.status === 409 && ghost.json?.missing?.includes('nope-variant'), 'unknown variant -> 409 with missing ids', ghost.status);

// ------------------------------------------------------------- concurrency
// Three orders, each for every remaining unit of the scarce variant, at once.
// Client-sent prices/totals must be ignored.
const attempts = 3;
const results = await Promise.all(
  Array.from({ length: attempts }, (_, i) =>
    call('/api/orders', {
      method: 'POST',
      customer: `${run}-${i}`,
      body: orderBody([{ id: scarce.id, qty: scarce.stock, price: 0.01 }], { promoCode: 'welcome10', totals: { total: 0 } }),
    }).then((r) => ({ ...r, customer: `${run}-${i}` }))
  )
);
const won = results.filter((r) => r.status === 201);
const lost = results.filter((r) => r.status === 409);
check(won.length === 1 && lost.length === attempts - 1, `${attempts} parallel orders for the last ${scarce.stock} unit(s) -> exactly 1 succeeds`,
  results.map((r) => r.status).join(','));

const order = won[0]?.json;
const placed = [];
if (order) {
  placed.push({ id: order.id, customer: won[0].customer });
  const expected = calcTotals([{ price: scarce.price, qty: scarce.stock }], 'WELCOME10');
  // Compare per key: jsonb does not preserve key order.
  check(Object.keys(expected).every((k) => order.totals[k] === expected[k]), 'server computed totals (client price ignored, promo normalised)',
    JSON.stringify(order.totals));
  const line = order.items?.[0];
  check(order.status === 'placed' && order.promoCode === 'WELCOME10' && order.payment?.last4 === '4242', 'order status, promo and last4 stored');
  check(line?.name === scarce.productName && line?.unitPrice === scarce.price && line?.sku === scarce.sku && line?.qty === scarce.stock,
    'line item snapshot (name, price, sku, qty)', JSON.stringify(line));
  check(lost[0]?.json?.short?.[0]?.available === 0, '409 reports what is left', JSON.stringify(lost[0]?.json));

  const after = (await getProduct(scarce.productId)).variants.find((v) => v.id === scarce.id);
  check(after?.stock === 0, 'stock is 0 after the winning order', after?.stock);

  const mine = await call('/api/orders', { customer: won[0].customer });
  check(mine.json?.some((o) => o.id === order.id), 'owner sees order in GET /api/orders');
  const other = await call(`/api/orders/${order.id}`, { customer: `${run}-stranger` });
  check(other.status === 404, "another customer can't read it", other.status);
  const strangerCancel = await call(`/api/orders/${order.id}/cancel`, { method: 'POST', customer: `${run}-stranger` });
  check(strangerCancel.status === 404, "another customer can't cancel it", strangerCancel.status);
}

// Duplicate lines for one variant are merged into a single line.
const dup = await call('/api/orders', { method: 'POST', body: orderBody([{ id: plenty.id, qty: 1 }, { id: plenty.id, qty: 1 }]) });
check(dup.status === 201 && dup.json?.items?.length === 1 && dup.json.items[0].qty === 2, 'duplicate lines merged', `${dup.status} ${JSON.stringify(dup.json?.items ?? dup.json)}`);
if (dup.status === 201) placed.push({ id: dup.json.id, customer: `${run}-a` });

// ------------------------------------------------------------------ cancel
for (const p of placed) {
  const c = await call(`/api/orders/${p.id}/cancel`, { method: 'POST', customer: p.customer });
  check(c.status === 200 && c.json?.status === 'cancelled', `cancel ${p.id}`, `${c.status} ${c.json?.error}`);
}
if (order) {
  const again = await call(`/api/orders/${order.id}/cancel`, { method: 'POST', customer: won[0].customer });
  check(again.status === 409, 'second cancel -> 409', again.status);
}
const restoredScarce = (await getProduct(scarce.productId)).variants.find((v) => v.id === scarce.id);
check(restoredScarce?.stock === scarce.stock, 'cancelling restores scarce stock', restoredScarce?.stock);
const restoredPlenty = (await getProduct(plenty.productId)).variants.find((v) => v.id === plenty.id);
check(restoredPlenty?.stock === plenty.stock, 'cancelling restores plentiful stock', restoredPlenty?.stock);

// -------------------------------------------------------- auth + sessions
// Uses ~3 store writes and ~8 of the 30 auth POSTs per 15 minutes.
const email = `${run}@example.com`;
const password = 'Smoke-pass-1234';
const signUp = await authCall('/sign-up/email', { body: { name: 'Smoke Shopper', email, password } });
check(signUp.status === 200 && signUp.json?.user?.email === email && /session_token=/.test(signUp.cookies), 'sign-up creates user + session cookie', `${signUp.status} ${signUp.text.slice(0, 120)}`);
const cookieA = signUp.cookies;
const setCookie = signUp.headers.getSetCookie().find((c) => c.includes('session_token=')) ?? '';
check(/HttpOnly/i.test(setCookie) && /SameSite=Lax/i.test(setCookie), 'session cookie is HttpOnly + SameSite=Lax', setCookie.replace(/=[^;]+/, '=…'));
if (isRemote) check(/Secure/i.test(setCookie), 'session cookie is Secure over https');

const dupe = await authCall('/sign-up/email', { body: { name: 'Again', email, password } });
check(dupe.status >= 400 && dupe.status < 500, 'duplicate email sign-up rejected', dupe.status);
const evil = await authCall('/sign-in/email', { body: { email, password }, origin: 'https://evil.example' });
check(evil.status === 403, 'sign-in from an untrusted origin -> 403', evil.status);
const shortPw = await authCall('/sign-up/email', { body: { name: 'Short', email: `${run}-short@example.com`, password: 'short' } });
check(shortPw.status === 400, 'password under 8 chars rejected', shortPw.status);

const sessionA = await authCall('/get-session', { cookie: cookieA });
check(sessionA.json?.user?.email === email, 'get-session returns the user');

// Guest order from one browser, then that browser signs in and claims it.
const guestCustomer = `${run}-auth`;
const guestOrder = await call('/api/orders', { method: 'POST', customer: guestCustomer, body: orderBody([{ id: plenty.id, qty: 1 }]) });
check(guestOrder.status === 201, 'guest order placed', guestOrder.status);
const claimAnon = await call('/api/account/claim-orders', { method: 'POST', customer: guestCustomer });
check(claimAnon.status === 401, 'claiming orders needs a session', claimAnon.status);
const claim = await call('/api/account/claim-orders', { method: 'POST', customer: guestCustomer, cookie: cookieA });
check(claim.status === 200 && claim.json?.claimed === 1, 'sign-in claims the browser’s guest orders', JSON.stringify(claim.json));
const otherDevice = await call('/api/orders', { customer: `${run}-device2`, cookie: cookieA });
check(otherDevice.json?.some((o) => o.id === guestOrder.json?.id), 'account sees the order from another device');
const guestAfter = await call('/api/orders', { customer: guestCustomer });
check(Array.isArray(guestAfter.json) && !guestAfter.json.some((o) => o.id === guestOrder.json?.id), 'signed-out browser no longer sees the claimed order');

const wrongPw = await authCall('/sign-in/email', { body: { email, password: 'not-the-password' } });
check(wrongPw.status === 401, 'wrong password -> 401', wrongPw.status);
const signIn = await authCall('/sign-in/email', { body: { email, password } });
check(signIn.status === 200 && /session_token=/.test(signIn.cookies), 'sign-in creates a second session', signIn.status);
const cookieB = signIn.cookies;

const sessions = await authCall('/list-sessions', { cookie: cookieA });
check(sessions.json?.length === 2, 'list-sessions shows both devices', sessions.json?.length);
const revoke = await authCall('/revoke-other-sessions', { body: {}, cookie: cookieB });
check(revoke.status === 200, 'revoke other sessions', revoke.status);
const revokedA = await authCall('/get-session', { cookie: cookieA });
check(revokedA.status === 200 && revokedA.json === null, 'revoked session is signed out immediately', revokedA.text.slice(0, 80));
const ordersAsRevoked = await call('/api/orders', { customer: `${run}-device2`, cookie: cookieA });
check(Array.isArray(ordersAsRevoked.json) && ordersAsRevoked.json.length === 0, 'revoked cookie no longer reads account orders', ordersAsRevoked.json?.length);

if (guestOrder.status === 201) {
  const c = await call(`/api/orders/${guestOrder.json.id}/cancel`, { method: 'POST', customer: `${run}-device3`, cookie: cookieB });
  check(c.status === 200 && c.json?.status === 'cancelled', 'account cancels its order from any device', `${c.status} ${c.json?.error}`);
}
const out = await authCall('/sign-out', { body: {}, cookie: cookieB });
check(out.status === 200, 'sign-out', out.status);
const afterOut = await authCall('/get-session', { cookie: cookieB });
check(afterOut.json === null, 'session gone after sign-out');

// --------------------------------------------------------- production only
if (isRemote || process.argv.includes('--prod')) {
  const page = await call('/orders');
  check(page.status === 200 && page.text.includes('<div id="root">'), 'SPA fallback serves index.html for client routes');
  check(!!page.headers.get('content-security-policy'), 'helmet CSP header present');
  const asset = page.text.match(/\/assets\/[^"]+\.js/)?.[0];
  if (asset) {
    const a = await fetch(base + asset);
    check(/immutable/.test(a.headers.get('cache-control') ?? ''), 'hashed assets cached immutable');
  }
}

// Remove this run's rows if we can reach the same database. Any smoke
// order still 'placed' (a failed run) gives its stock back first.
if (process.env.DATABASE_URL && !process.argv.includes('--keep')) {
  const { Pool } = await import('@neondatabase/serverless');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await pool.query(`
    UPDATE product_variants v SET stock = v.stock + x.qty
    FROM (SELECT i.variant_id, sum(i.qty)::int AS qty
          FROM order_items i JOIN orders o ON o.id = i.order_id
          WHERE o.customer_id LIKE 'smoke-%' AND o.status = 'placed'
          GROUP BY i.variant_id) x
    WHERE v.id = x.variant_id`);
  const { rowCount } = await pool.query("DELETE FROM orders WHERE customer_id LIKE 'smoke-%'");
  // Sessions and accounts cascade with the user.
  const users = await pool.query(`DELETE FROM "user" WHERE email LIKE 'smoke-%@example.com'`);
  await pool.end();
  console.log(`\n       deleted ${rowCount} smoke-test orders and ${users.rowCount} users via DATABASE_URL${isRemote ? ' (if this is not the deployed database, the remote rows stay cancelled)' : ''}`);
}

console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
