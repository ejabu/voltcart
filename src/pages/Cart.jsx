import { Link, useNavigate } from 'react-router-dom';
import { useCart } from '../context/CartContext';
import { useCartLines } from '../utils/useCartLines';
import { STORE } from '../config/domain';
import { formatPrice } from '../utils/pricing';
import { usePromo } from '../utils/usePromo';
import OrderSummary from '../components/OrderSummary';
import ProductImage from '../components/ProductImage';
import QtyStepper from '../components/QtyStepper';
import Spinner from '../components/Spinner';

export default function Cart() {
  const cart = useCart();
  const navigate = useNavigate();
  const [promoCode, setPromoCode] = usePromo();
  const { lines, totals, problems, isPending, isError, error } = useCartLines(promoCode);

  if (cart.items.length === 0) {
    return (
      <div className="empty">
        <p className="empty-emoji">🛒</p>
        <h2>Your cart is empty</h2>
        <Link to="/" className="btn btn-primary">Start shopping</Link>
      </div>
    );
  }
  if (isPending) return <Spinner label="Checking prices and stock…" />;

  return (
    <>
      <h1>Your cart</h1>
      {isError && <p className="error banner">Couldn't refresh prices: {error.message}</p>}
      <div className="two-col">
        <ul className="cart-lines">
          {lines.map((l) => (
            <li key={l.variantId} className={`cart-line${l.problem ? ' has-problem' : ''}`}>
              <Link to={`/p/${l.productId}?v=${encodeURIComponent(l.variantId)}`}>
                <ProductImage emoji={l.emoji} color={l.color} size="sm" />
              </Link>
              <div className="cart-line-info">
                <Link to={`/p/${l.productId}?v=${encodeURIComponent(l.variantId)}`} className="cart-line-name">{l.name}</Link>
                <span className="muted small">{l.label}</span>
                {l.problem && <span className="error small">{l.problem}</span>}
                <div className="cart-line-actions">
                  {l.available > 0 && (
                    <QtyStepper
                      value={l.qty}
                      max={l.max}
                      onChange={(n) => cart.setQty(l.variantId, Math.min(n, l.max))}
                    />
                  )}
                  <button type="button" className="link-btn small" onClick={() => cart.remove(l.variantId)}>Remove</button>
                </div>
              </div>
              <strong className="cart-line-price">{formatPrice(l.price * l.qty)}</strong>
            </li>
          ))}
        </ul>
        <OrderSummary totals={totals} promoCode={promoCode} onPromo={setPromoCode}>
          {problems > 0 && <p className="notice small">Fix the highlighted items to continue.</p>}
          <button type="button" className="btn btn-primary btn-block" disabled={problems > 0} onClick={() => navigate('/checkout')}>
            Checkout
          </button>
          <p className="muted small center">Up to {STORE.maxQtyPerLine} of each item per order.</p>
        </OrderSummary>
      </div>
    </>
  );
}
