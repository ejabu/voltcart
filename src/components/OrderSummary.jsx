import { useState } from 'react';
import { formatPrice, normalizePromo, PROMOS } from '../utils/pricing';

// Totals panel shared by the cart and checkout. `totals` comes from
// calcTotals (a preview; the server recomputes on order).
export default function OrderSummary({ title = 'Order summary', totals, promoCode, onPromo, children }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');

  // Not a <form>: on checkout this panel sits inside the checkout form, and
  // nested forms are invalid HTML (Enter here would submit the order).
  const apply = () => {
    const c = normalizePromo(code);
    if (!PROMOS[c]) return setError('That code is not valid.');
    setError('');
    setCode('');
    onPromo(c);
  };

  return (
    <aside className="summary">
      <h2>{title}</h2>
      <dl>
        <div><dt>Subtotal</dt><dd>{formatPrice(totals.subtotal)}</dd></div>
        {totals.discount > 0 && <div className="discount"><dt>Discount</dt><dd>−{formatPrice(totals.discount)}</dd></div>}
        <div><dt>Shipping</dt><dd>{totals.shipping === 0 ? 'Free' : formatPrice(totals.shipping)}</dd></div>
        <div><dt>Tax</dt><dd>{formatPrice(totals.tax)}</dd></div>
        <div className="total"><dt>Total</dt><dd>{formatPrice(totals.total)}</dd></div>
      </dl>

      {onPromo && (promoCode ? (
        <p className="promo-applied">
          ✓ {promoCode}: {PROMOS[promoCode].label}{' '}
          <button type="button" className="link-btn" onClick={() => onPromo(null)}>Remove</button>
        </p>
      ) : (
        <div className="promo">
          <input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                apply();
              }
            }}
            placeholder="Promo code"
            aria-label="Promo code"
          />
          <button type="button" className="btn btn-sm" onClick={apply}>Apply</button>
        </div>
      ))}
      {error && <p className="error small">{error}</p>}
      {children}
    </aside>
  );
}
