import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { getOrders } from '../services/api';
import { formatPrice } from '../utils/pricing';
import { formatDateTime } from '../utils/format';
import Spinner from '../components/Spinner';
import { useSession } from '../utils/useSession';

export default function Orders() {
  const { user } = useSession();
  // Keyed by user so signing in or out never shows the other view's cache.
  const orders = useQuery({ queryKey: ['orders', user?.id ?? 'guest'], queryFn: getOrders });
  const guestHint = !user && (
    <p className="notice small">
      Showing orders from this browser only. <Link to="/signin?next=/orders">Sign in</Link> to keep them with your account and see them on every device.
    </p>
  );

  if (orders.isPending) return <Spinner label="Loading orders…" />;
  if (orders.isError) return <p className="error banner">{orders.error.message}</p>;
  if (orders.data.length === 0) {
    return (
      <div className="empty">
        <p className="empty-emoji">📦</p>
        <h2>No orders yet</h2>
        <p className="muted">{user ? 'Orders you place show up here.' : 'Orders placed from this browser show up here.'}</p>
        <Link to="/" className="btn btn-primary">Start shopping</Link>
        {!user && <p className="small"><Link to="/signin?next=/orders">Sign in</Link> to see orders from your account.</p>}
      </div>
    );
  }

  return (
    <>
      <h1>Your orders</h1>
      {guestHint}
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
