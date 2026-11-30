import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { cancelOrder, getOrder } from '../services/api';
import { STORE } from '../config/domain';
import { formatPrice } from '../utils/pricing';
import { formatDateTime } from '../utils/format';
import { useToast } from '../context/ToastContext';
import OrderSummary from '../components/OrderSummary';
import ProductImage from '../components/ProductImage';
import Spinner from '../components/Spinner';
import NotFound from './NotFound';

export default function OrderDetail() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const order = useQuery({ queryKey: ['order', id], queryFn: () => getOrder(id) });

  const cancel = useMutation({
    mutationFn: () => cancelOrder(id),
    onSuccess: (o) => {
      queryClient.setQueryData(['order', id], o);
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['product'] });
      setConfirming(false);
      toast('Order cancelled');
    },
  });

  if (order.isPending) return <Spinner label="Loading order…" />;
  if (order.isError) return <p className="error banner">{order.error.message}</p>;
  if (!order.data) return <NotFound />;

  const o = order.data;
  const s = o.shipping;
  const justPlaced = params.get('placed') === '1' && o.status === 'placed';

  return (
    <>
      {justPlaced ? (
        <div className="confirm-banner">
          <span className="empty-emoji" aria-hidden="true">🎉</span>
          <div>
            <h1>Thanks, your order is placed!</h1>
            <p>Order <strong>{o.id}</strong>. A confirmation would be sent to {s.email}.</p>
          </div>
        </div>
      ) : (
        <h1>Order {o.id} <span className={`status ${o.status}`}>{o.status}</span></h1>
      )}

      <div className="two-col">
        <div>
          <section className="panel">
            <h2>Items</h2>
            <ul className="cart-lines compact">
              {o.items.map((i) => (
                <li key={i.lineNo} className="cart-line">
                  <Link to={`/p/${i.productId}?v=${encodeURIComponent(i.variantId)}`}>
                    <ProductImage emoji={i.emoji} color={i.color} size="sm" />
                  </Link>
                  <div className="cart-line-info">
                    <span className="cart-line-name">{i.name}</span>
                    <span className="muted small">{i.label} · {i.qty} × {formatPrice(i.unitPrice)}</span>
                  </div>
                  <strong className="cart-line-price">{formatPrice(i.unitPrice * i.qty)}</strong>
                </li>
              ))}
            </ul>
          </section>

          <section className="panel">
            <h2>Shipping to</h2>
            <p className="address">
              {s.name}<br />
              {s.address1}{s.address2 && <>, {s.address2}</>}<br />
              {s.city}{s.region && `, ${s.region}`} {s.postalCode}<br />
              {STORE.countries[s.country] ?? s.country}
            </p>
            <p className="muted small">
              Placed {formatDateTime(o.createdAt)}
              {o.payment?.last4 && <> · Card ending {o.payment.last4}</>}
              {o.cancelledAt && <> · Cancelled {formatDateTime(o.cancelledAt)}</>}
            </p>
          </section>
        </div>

        <OrderSummary title="Payment summary" totals={o.totals}>
          {o.promoCode && <p className="promo-applied">Promo {o.promoCode} applied</p>}
          {o.status === 'placed' && (
            confirming ? (
              <div className="confirm-cancel">
                <p className="small">Cancel this order? Items go back in stock.</p>
                <button type="button" className="btn btn-danger btn-sm" disabled={cancel.isPending} onClick={() => cancel.mutate()}>
                  {cancel.isPending ? 'Cancelling…' : 'Yes, cancel order'}
                </button>
                <button type="button" className="btn btn-sm cancel-keep" onClick={() => setConfirming(false)}>Keep it</button>
              </div>
            ) : (
              <button type="button" className="btn btn-block" onClick={() => setConfirming(true)}>Cancel order</button>
            )
          )}
          {cancel.error && <p className="error small">{cancel.error.message}</p>}
          <Link to="/orders" className="btn btn-block">All orders</Link>
        </OrderSummary>
      </div>
    </>
  );
}
