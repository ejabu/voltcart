import { useQuery } from '@tanstack/react-query';
import { getVariants } from '../services/api';
import { useCart } from '../context/CartContext';
import { STORE } from '../config/domain';
import { calcTotals } from './pricing';

// Merges the stored cart with live price and stock from the server, flags
// lines that can't be ordered as-is, and previews totals.
export function useCartLines(promoCode) {
  const cart = useCart();
  const ids = cart.items.map((i) => i.variantId).sort();
  const live = useQuery({
    queryKey: ['variants', ids],
    queryFn: () => getVariants(ids),
    enabled: ids.length > 0,
    staleTime: 0,
  });

  const byId = new Map((live.data ?? []).map((v) => [v.id, v]));
  const lines = cart.items.map((item) => {
    const v = byId.get(item.variantId);
    if (!live.data) return { ...item, available: STORE.maxQtyPerLine, max: STORE.maxQtyPerLine, problem: null };
    if (!v) return { ...item, available: 0, max: 0, problem: 'No longer available. Please remove it.' };
    const max = Math.min(v.stock, STORE.maxQtyPerLine);
    const problem =
      v.stock === 0 ? 'Out of stock. Please remove it.'
        : item.qty > v.stock ? `Only ${v.stock} left. Lower the quantity.`
          : null;
    return { ...item, name: v.productName, label: v.label, emoji: v.emoji, color: v.color, price: v.price, available: v.stock, max, problem };
  });

  const totals = calcTotals(lines.filter((l) => !l.problem).map((l) => ({ price: l.price, qty: l.qty })), promoCode);
  return {
    lines,
    totals,
    problems: lines.filter((l) => l.problem).length,
    isPending: ids.length > 0 && live.isPending,
    isError: live.isError,
    error: live.error,
  };
}
