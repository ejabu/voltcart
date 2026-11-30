import { Link } from 'react-router-dom';
import { formatPrice } from '../utils/pricing';
import { STORE } from '../config/domain';
import { useWishlist } from '../context/WishlistContext';
import ProductImage from './ProductImage';
import Stars from './Stars';

export default function ProductCard({ product }) {
  const wishlist = useWishlist();
  const saved = wishlist.has(product.id);
  const soldOut = product.stock === 0;
  const fromPrice = product.minPrice !== product.maxPrice;

  return (
    <article className="card">
      <Link to={`/p/${product.id}`} className="card-link">
        <ProductImage emoji={product.emoji} color={product.color}>
          {soldOut && <span className="tag tag-muted">Sold out</span>}
          {!soldOut && product.compareAt > product.minPrice && <span className="tag tag-sale">Sale</span>}
        </ProductImage>
        <div className="card-body">
          <p className="muted small brand">{product.brand}</p>
          <h3 className="card-title">{product.name}</h3>
          <Stars rating={product.rating} />
        </div>
      </Link>
      <div className="card-footer">
        <span>
          {fromPrice && <span className="muted small">from </span>}
          <span className="price">{formatPrice(product.minPrice)}</span>
          {!soldOut && product.stock <= STORE.lowStockThreshold && (
            <span className="low-stock small"> · only {product.stock} left</span>
          )}
        </span>
        <button
          type="button"
          className={`icon-btn${saved ? ' active' : ''}`}
          aria-pressed={saved}
          aria-label={saved ? `Remove ${product.name} from wishlist` : `Save ${product.name} to wishlist`}
          onClick={() => wishlist.toggle(product)}
        >
          {saved ? '♥' : '♡'}
        </button>
      </div>
    </article>
  );
}
