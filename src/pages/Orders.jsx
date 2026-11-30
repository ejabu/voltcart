import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { getOrders } from '../services/api';
import { formatPrice } from '../utils/pricing';
import { formatDateTime } from '../utils/format';
import Spinner from '../components/Spinner';

export default function Orders() {
  const orders = useQuery({ queryKey: ['orders'], queryFn: getOrders });

  if (orders.isPending) return <Spinner label="Loading orders…" />;
  if (orders.isError) return <p className="error banner">{orders.error.message}</p>;
  if (orders.data.length === 0) {
    return (
      <div className="empty">
        <p className="empty-emoji">📦</p>
        <h2>No orders yet</h2>
        <p className="muted">Orders placed from this browser show up here.</p>
        <Link to="/" className="btn btn-primary">Start shopping</Link>
      </div>
    );
  }

  return (
    <>
      <h1>Your orders</h1>
      <ul className="orders">
        {orders.data.map((o) => {
          const count = o.items.reduce((s, i) => s + i.qty, 0);
          return (
            <li key={o.id}>
              <Link to={`/orders/${o.id}`} className="order-row">
                <span className="order-emojis" aria-hidden="true">{o.items.slice(0, 3).map((i) => i.emoji).join('')}</span>
                <span className="order-meta">
                  <strong>{o.id}</strong>
                  <span className="muted small">{formatDateTime(o.createdAt)} · {count} item{count === 1 ? '' : 's'}</span>
                </span>
                <span className={`status ${o.status}`}>{o.status}</span>
                <strong>{formatPrice(o.totals.total)}</strong>
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}
