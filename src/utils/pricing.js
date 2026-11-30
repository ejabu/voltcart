// Imported by both the React app (to preview totals) and the server (which
// recomputes them from database prices and stores its own result). Keep it
// free of browser-only APIs. A pricing change here changes both sides.
export const CURRENCY = 'USD';
export const TAX_RATE = 0.08;
export const SHIPPING_FEE = 7.99;
export const FREE_SHIPPING_OVER = 99; // subtotal after discount, before tax

export const PROMOS = {
  WELCOME10: { type: 'percent', value: 10, label: '10% off your order' },
  FREESHIP: { type: 'shipping', label: 'Free shipping' },
};

const round = (n) => Math.round(n * 100) / 100;

export const normalizePromo = (code) => (typeof code === 'string' ? code.trim().toUpperCase() : '');

// lines: [{ price, qty }]
export function calcTotals(lines, promoCode) {
  const subtotal = round(lines.reduce((s, l) => s + l.price * l.qty, 0));
  const promo = PROMOS[normalizePromo(promoCode)];
  const discount = promo?.type === 'percent' ? round((subtotal * promo.value) / 100) : 0;
  const afterDiscount = round(subtotal - discount);
  const shipping =
    lines.length === 0 || promo?.type === 'shipping' || afterDiscount >= FREE_SHIPPING_OVER ? 0 : SHIPPING_FEE;
  const tax = round(afterDiscount * TAX_RATE);
  const total = round(afterDiscount + shipping + tax);
  return { subtotal, discount, shipping, tax, total };
}

const fmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: CURRENCY });
export const formatPrice = (n) => fmt.format(n);
