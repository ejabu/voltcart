// The only place the React app talks to the backend (server/api.js).
// Pages call these functions (through TanStack Query) and never fetch()
// directly, so the API can change without touching pages.
import { load, save } from './storage';

// Anonymous per-browser id; orders are scoped to it until auth exists.
// In-memory fallback keeps one id per page load if storage is blocked.
let memoryId = null;
function customerId() {
  let id = load('customerId', null) ?? memoryId;
  if (!id) {
    id = crypto.randomUUID();
    memoryId = id;
    save('customerId', id);
  }
  return id;
}

async function request(path, { method = 'GET', body } = {}) {
  const res = await fetch('/api' + path, {
    method,
    headers: {
      'X-Customer-Id': customerId(),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

// Returns null instead of throwing for a 404.
const orNull = (p) => p.catch((err) => (err.status === 404 ? null : Promise.reject(err)));

export const getCategories = () => request('/categories');

export function getProducts({ search = '', category = '', sort = 'featured' } = {}) {
  return request('/products?' + new URLSearchParams({ search, category, sort }));
}

export const getProduct = (id) => orNull(request('/products/' + encodeURIComponent(id)));

// Live price and stock for cart lines.
export const getVariants = (ids) =>
  ids.length ? request('/variants?' + new URLSearchParams({ ids: ids.join(',') })) : Promise.resolve([]);

// The server re-reads prices and stock and computes totals; only variant
// ids, quantities, shipping details, last4 and the promo code are sent.
export const createOrder = ({ items, shipping, payment, promoCode }) =>
  request('/orders', {
    method: 'POST',
    body: { items: items.map(({ id, qty }) => ({ id, qty })), shipping, payment, promoCode },
  });

export const getOrders = () => request('/orders');

export const getOrder = (id) => orNull(request('/orders/' + encodeURIComponent(id)));

export const cancelOrder = (id) => request(`/orders/${encodeURIComponent(id)}/cancel`, { method: 'POST' });

// Attach this browser's guest orders to the signed-in account.
export const claimOrders = () => request('/account/claim-orders', { method: 'POST' });
