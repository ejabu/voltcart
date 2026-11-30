import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { load, save } from '../services/storage';

// Saved products (display snapshots: id, name, brand, emoji, color, minPrice).
// The product page always shows live data.
const WishlistContext = createContext(null);

export function WishlistProvider({ children }) {
  const [items, setItems] = useState(() => {
    const saved = load('wishlist', []);
    return Array.isArray(saved) ? saved.filter((i) => i && typeof i.id === 'string') : [];
  });

  useEffect(() => save('wishlist', items), [items]);

  const has = useCallback((id) => items.some((i) => i.id === id), [items]);
  const toggle = useCallback((product) => {
    setItems((cur) =>
      cur.some((i) => i.id === product.id)
        ? cur.filter((i) => i.id !== product.id)
        : [...cur, {
            id: product.id, name: product.name, brand: product.brand,
            emoji: product.emoji, color: product.color, minPrice: product.minPrice,
          }]
    );
  }, []);

  const value = useMemo(() => ({ items, has, toggle }), [items, has, toggle]);
  return <WishlistContext.Provider value={value}>{children}</WishlistContext.Provider>;
}

export function useWishlist() {
  const ctx = useContext(WishlistContext);
  if (!ctx) throw new Error('useWishlist must be used inside WishlistProvider');
  return ctx;
}
