import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { load, save } from '../services/storage';
import { STORE } from '../config/domain';

// Cart lines live in localStorage: { variantId, productId, qty, name,
// label, emoji, color, price }. name/label/price are display snapshots;
// the cart page refreshes price and stock from the server, and the server
// prices the order itself.
const CartContext = createContext(null);

const clampQty = (n) => Math.max(1, Math.min(STORE.maxQtyPerLine, Math.floor(n) || 1));

export function CartProvider({ children }) {
  const [items, setItems] = useState(() => {
    const saved = load('cart', []);
    return Array.isArray(saved) ? saved.filter((i) => i && typeof i.variantId === 'string') : [];
  });

  useEffect(() => save('cart', items), [items]);

  const add = useCallback((line, qty = 1) => {
    setItems((cur) => {
      const existing = cur.find((i) => i.variantId === line.variantId);
      if (existing) {
        return cur.map((i) => (i.variantId === line.variantId ? { ...i, ...line, qty: clampQty(i.qty + qty) } : i));
      }
      if (cur.length >= STORE.maxLines) return cur;
      return [...cur, { ...line, qty: clampQty(qty) }];
    });
  }, []);

  const setQty = useCallback((variantId, qty) => {
    setItems((cur) => cur.map((i) => (i.variantId === variantId ? { ...i, qty: clampQty(qty) } : i)));
  }, []);

  const remove = useCallback((variantId) => setItems((cur) => cur.filter((i) => i.variantId !== variantId)), []);
  const clear = useCallback(() => setItems([]), []);

  const value = useMemo(
    () => ({ items, count: items.reduce((s, i) => s + i.qty, 0), add, setQty, remove, clear }),
    [items, add, setQty, remove, clear]
  );
  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used inside CartProvider');
  return ctx;
}
