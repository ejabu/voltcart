import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { getProduct } from '../services/api';
import { STORE, variantLabel } from '../config/domain';
import { formatPrice } from '../utils/pricing';
import { useCart } from '../context/CartContext';
import { useWishlist } from '../context/WishlistContext';
import { useToast } from '../context/ToastContext';
import ProductImage from '../components/ProductImage';
import QtyStepper from '../components/QtyStepper';
import Spinner from '../components/Spinner';
import Stars from '../components/Stars';
import NotFound from './NotFound';

export default function ProductDetail() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const product = useQuery({ queryKey: ['product', id], queryFn: () => getProduct(id) });

  if (product.isPending) return <Spinner label="Loading product…" />;
  if (product.isError) return <p className="error banner">{product.error.message}</p>;
  if (!product.data) return <NotFound />;

  const p = product.data;
  // The selected variant lives in the URL (?v=), so a link shares the exact SKU.
  const selected =
    p.variants.find((v) => v.id === params.get('v')) ?? p.variants.find((v) => v.stock > 0) ?? p.variants[0];

  const pick = (name, value) => {
    const wanted = { ...selected.options, [name]: value };
    const match =
      p.variants.find((v) => p.optionNames.every((n) => v.options[n] === wanted[n])) ??
      p.variants.find((v) => v.options[name] === value);
    if (match) setParams({ v: match.id }, { replace: true });
  };

  return (
    <>
      <nav className="breadcrumbs small">
        <Link to="/">Shop</Link> / <Link to={`/?category=${encodeURIComponent(p.category)}`}>{p.category}</Link> / <span className="muted">{p.name}</span>
      </nav>
      <div className="detail">
        <ProductImage emoji={p.emoji} color={p.color} size="lg" />
        <div>
          <p className="muted brand">{p.brand}</p>
          <h1 className="detail-title">{p.name}</h1>
          <Stars rating={p.rating} />
          <p>{p.description}</p>

          {p.optionNames.map((name) => {
            const values = [...new Set(p.variants.map((v) => v.options[name]))];
            return (
              <div className="option-group" key={name}>
                <p className="option-name">{name}: <strong>{selected.options[name]}</strong></p>
                <div className="chips">
                  {values.map((value) => {
                    const combo = p.variants.find((v) =>
                      p.optionNames.every((n) => (n === name ? v.options[n] === value : v.options[n] === selected.options[n]))
                    );
                    const unavailable = !combo || combo.stock === 0;
                    return (
                      <button
                        key={value}
                        type="button"
                        className={`chip${selected.options[name] === value ? ' active' : ''}${unavailable ? ' unavailable' : ''}`}
                        aria-pressed={selected.options[name] === value}
                        onClick={() => pick(name, value)}
                      >
                        {value}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}

          <BuyBox key={selected.id} product={p} variant={selected} />

          <h2>Highlights</h2>
          <ul className="features">
            {p.features.map((f) => <li key={f}>{f}</li>)}
          </ul>
          <p className="muted small">SKU {selected.sku}</p>
        </div>
      </div>
    </>
  );
}

// Keyed by variant id, so quantity resets when the shopper switches variant.
function BuyBox({ product, variant }) {
  const cart = useCart();
  const wishlist = useWishlist();
  const toast = useToast();
  const [qty, setQty] = useState(1);

  const inCart = cart.items.find((i) => i.variantId === variant.id)?.qty ?? 0;
  const max = Math.min(variant.stock, STORE.maxQtyPerLine) - inCart;
  const saved = wishlist.has(product.id);

  const addToCart = () => {
    cart.add({
      variantId: variant.id,
      productId: product.id,
      name: product.name,
      label: variantLabel(variant.options),
      emoji: product.emoji,
      color: product.color,
      price: variant.price,
    }, qty);
    toast(`Added ${qty} × ${product.name} to your cart`);
    setQty(1);
  };

  return (
    <div className="buy-box">
      <div className="price-row">
        <span className="price lg">{formatPrice(variant.price)}</span>
        {variant.compareAt > variant.price && <s className="muted">{formatPrice(variant.compareAt)}</s>}
        {variant.stock === 0 ? (
          <span className="stock out">Out of stock</span>
        ) : variant.stock <= STORE.lowStockThreshold ? (
          <span className="stock low">Only {variant.stock} left</span>
        ) : (
          <span className="stock in">In stock</span>
        )}
      </div>
      {inCart > 0 && <p className="muted small">{inCart} already in your cart.</p>}
      <div className="buy-actions">
        {max > 0 && <QtyStepper value={qty} max={max} onChange={(n) => setQty(Math.max(1, Math.min(max, n)))} />}
        <button type="button" className="btn btn-primary" disabled={max < 1} onClick={addToCart}>
          {variant.stock === 0 ? 'Sold out' : max < 1 ? 'Max in cart' : 'Add to cart'}
        </button>
        <button type="button" className="btn" aria-pressed={saved} onClick={() => wishlist.toggle(product)}>
          {saved ? '♥ Saved' : '♡ Save'}
        </button>
      </div>
    </div>
  );
}
