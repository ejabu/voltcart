import { Link } from 'react-router-dom';
import { useWishlist } from '../context/WishlistContext';
import { formatPrice } from '../utils/pricing';
import ProductImage from '../components/ProductImage';

export default function Wishlist() {
  const wishlist = useWishlist();

  if (wishlist.items.length === 0) {
    return (
      <div className="empty">
        <p className="empty-emoji">♡</p>
        <h2>Nothing saved yet</h2>
        <p className="muted">Tap the heart on any product to save it for later.</p>
        <Link to="/" className="btn btn-primary">Browse products</Link>
      </div>
    );
  }

  return (
    <>
      <h1>Wishlist</h1>
      <div className="grid">
        {wishlist.items.map((p) => (
          <article key={p.id} className="card">
            <Link to={`/p/${p.id}`} className="card-link">
              <ProductImage emoji={p.emoji} color={p.color} />
              <div className="card-body">
                <p className="muted small brand">{p.brand}</p>
                <h3 className="card-title">{p.name}</h3>
              </div>
            </Link>
            <div className="card-footer">
              <span><span className="muted small">from </span><span className="price">{formatPrice(p.minPrice)}</span></span>
              <button type="button" className="link-btn small" onClick={() => wishlist.toggle(p)}>Remove</button>
            </div>
          </article>
        ))}
      </div>
    </>
  );
}
