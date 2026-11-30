import { useEffect, useState } from 'react';
import { Link, NavLink, useNavigate, useSearchParams } from 'react-router-dom';
import { STORE } from '../config/domain';
import { useCart } from '../context/CartContext';
import { useWishlist } from '../context/WishlistContext';
import { useSession } from '../utils/useSession';

export default function Header() {
  const [params] = useSearchParams();
  const [query, setQuery] = useState(params.get('q') ?? '');
  const navigate = useNavigate();
  const { count } = useCart();
  const wishlist = useWishlist();
  const { user, isPending } = useSession();

  // Keep the box in sync when the URL changes (e.g. "clear filters").
  useEffect(() => {
    setQuery(params.get('q') ?? '');
  }, [params]);

  const onSubmit = (e) => {
    e.preventDefault();
    const next = new URLSearchParams(params);
    if (query.trim()) next.set('q', query.trim());
    else next.delete('q');
    navigate({ pathname: '/', search: next.toString() });
  };

  return (
    <header className="header">
      <div className="container header-inner">
        <Link to="/" className="logo">{STORE.emoji} {STORE.appName}</Link>

        <form className="search" onSubmit={onSubmit} role="search">
          <input
            type="search"
            placeholder="Search gadgets, brands…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search products"
          />
          <button type="submit" aria-label="Search">🔍</button>
        </form>

        <nav className="nav">
          <NavLink to="/orders">Orders</NavLink>
          <NavLink to="/wishlist" aria-label={`Wishlist, ${wishlist.items.length} items`}>
            ♡ <span className="nav-label">Wishlist</span>
            {wishlist.items.length > 0 && <span className="badge">{wishlist.items.length}</span>}
          </NavLink>
          <NavLink to="/cart" className="cart-link" aria-label={`Cart, ${count} items`}>
            🛒 <span className="nav-label">Cart</span>
            {count > 0 && <span className="badge">{count}</span>}
          </NavLink>
          {!isPending && (user ? (
            <NavLink to="/account" className="account-link" aria-label={`Account for ${user.name}`}>
              <span className="avatar" aria-hidden="true">{user.name.trim().charAt(0).toUpperCase()}</span>
              <span className="nav-label">{user.name.split(' ')[0]}</span>
            </NavLink>
          ) : (
            <NavLink to="/signin">Sign in</NavLink>
          ))}
        </nav>
      </div>
    </header>
  );
}
