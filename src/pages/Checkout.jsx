import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { createOrder } from '../services/api';
import { STORE } from '../config/domain';
import { formatPrice } from '../utils/pricing';
import { useCartLines } from '../utils/useCartLines';
import { usePromo } from '../utils/usePromo';
import { useCart } from '../context/CartContext';
import { SESSION_KEY } from '../utils/useSession';
import OrderSummary from '../components/OrderSummary';
import Spinner from '../components/Spinner';

const EMPTY = {
  name: '', email: '', phone: '', address1: '', address2: '', city: '', region: '', postalCode: '', country: 'US',
};

export default function Checkout() {
  const cart = useCart();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [promoCode, setPromoCode] = usePromo();
  const { lines, totals, problems, isPending } = useCartLines(promoCode);
  // Prefill contact details for signed-in shoppers (the header has already
  // loaded the session into the cache).
  const [shipping, setShipping] = useState(() => {
    const user = queryClient.getQueryData(SESSION_KEY)?.user;
    return { ...EMPTY, name: user?.name ?? '', email: user?.email ?? '' };
  });
  const [card, setCard] = useState({ number: '', expiry: '', cvc: '' });
  const [formError, setFormError] = useState('');
  // Set once the order is placed, so clearing the cart doesn't bounce the
  // shopper back to the empty cart before the redirect to the order.
  const placed = useRef(false);

  const order = useMutation({
    mutationFn: createOrder,
    onSuccess: (o) => {
      placed.current = true;
      cart.clear();
      setPromoCode(null);
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['product'] });
      navigate(`/orders/${o.id}?placed=1`, { replace: true });
    },
    onError: (err) => {
      // Stock or availability changed: refresh the cart lines.
      if (err.status === 409) queryClient.invalidateQueries({ queryKey: ['variants'] });
    },
  });

  if (cart.items.length === 0 && !placed.current) return <Navigate to="/cart" replace />;
  if (isPending) return <Spinner label="Preparing checkout…" />;

  const set = (key) => (e) => setShipping((s) => ({ ...s, [key]: e.target.value }));
  const digits = card.number.replace(/\D/g, '');

  const submit = (e) => {
    e.preventDefault();
    setFormError('');
    if (STORE.requirePayment) {
      if (digits.length < 13 || digits.length > 19) return setFormError('Enter a card number (demo: 4242 4242 4242 4242).');
      if (!/^(0[1-9]|1[0-2])\s*\/\s*\d{2}$/.test(card.expiry)) return setFormError('Enter the expiry as MM/YY.');
      if (!/^\d{3,4}$/.test(card.cvc)) return setFormError('Enter the 3 or 4 digit security code.');
    }
    order.mutate({
      items: lines.map((l) => ({ id: l.variantId, qty: l.qty })),
      shipping,
      // Only the last four digits ever leave the browser.
      payment: STORE.requirePayment ? { last4: digits.slice(-4) } : undefined,
      promoCode,
    });
  };

  return (
    <>
      <h1>Checkout</h1>
      <form className="two-col checkout-form" onSubmit={submit} noValidate>
        <div>
          <fieldset>
            <legend>Contact</legend>
            <div className="row">
              <Field label="Full name" value={shipping.name} onChange={set('name')} autoComplete="name" required />
              <Field label="Email" type="email" value={shipping.email} onChange={set('email')} autoComplete="email" required />
            </div>
            <Field label="Phone (optional)" type="tel" value={shipping.phone} onChange={set('phone')} autoComplete="tel" />
          </fieldset>

          <fieldset>
            <legend>Shipping address</legend>
            <Field label="Address" value={shipping.address1} onChange={set('address1')} autoComplete="address-line1" required />
            <Field label="Apartment, suite (optional)" value={shipping.address2} onChange={set('address2')} autoComplete="address-line2" />
            <div className="row">
              <Field label="City" value={shipping.city} onChange={set('city')} autoComplete="address-level2" required />
              <Field label="State / region" value={shipping.region} onChange={set('region')} autoComplete="address-level1" />
            </div>
            <div className="row">
              <Field label="Postal code" value={shipping.postalCode} onChange={set('postalCode')} autoComplete="postal-code" required />
              <label className="field">
                <span>Country</span>
                <select value={shipping.country} onChange={set('country')} autoComplete="country">
                  {Object.entries(STORE.countries).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
                </select>
              </label>
            </div>
          </fieldset>

          {STORE.requirePayment && (
            <fieldset>
              <legend>Payment</legend>
              <p className="notice small">Demo store: no charge is made and only the last four digits are sent. Use 4242 4242 4242 4242.</p>
              <Field
                label="Card number"
                inputMode="numeric"
                autoComplete="off"
                value={card.number}
                onChange={(e) => setCard((c) => ({ ...c, number: e.target.value.replace(/[^\d ]/g, '').slice(0, 23) }))}
                placeholder="4242 4242 4242 4242"
              />
              <div className="row">
                <Field label="Expiry (MM/YY)" autoComplete="off" value={card.expiry} onChange={(e) => setCard((c) => ({ ...c, expiry: e.target.value.slice(0, 7) }))} placeholder="12/29" />
                <Field label="CVC" inputMode="numeric" autoComplete="off" value={card.cvc} onChange={(e) => setCard((c) => ({ ...c, cvc: e.target.value.replace(/\D/g, '').slice(0, 4) }))} placeholder="123" />
              </div>
            </fieldset>
          )}
        </div>

        <OrderSummary totals={totals} promoCode={promoCode} onPromo={setPromoCode}>
          <ul className="summary-items">
            {lines.map((l) => (
              <li key={l.variantId}>
                <span>{l.qty} × {l.name} <span className="muted small">{l.label}</span></span>
                <span>{formatPrice(l.price * l.qty)}</span>
              </li>
            ))}
          </ul>
          {(formError || order.error) && <p className="error banner small">{formError || order.error.message}</p>}
          {problems > 0 ? (
            <Link to="/cart" className="btn btn-block">Review cart</Link>
          ) : (
            <button type="submit" className="btn btn-primary btn-block" disabled={order.isPending}>
              {order.isPending ? 'Placing order…' : `Place order · ${formatPrice(totals.total)}`}
            </button>
          )}
        </OrderSummary>
      </form>
    </>
  );
}

function Field({ label, ...props }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input {...props} />
    </label>
  );
}
