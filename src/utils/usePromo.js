import { useCallback, useState } from 'react';
import { load, save } from '../services/storage';
import { PROMOS } from './pricing';

// Applied promo code, remembered between the cart and checkout pages.
export function usePromo() {
  const [code, setCode] = useState(() => {
    const saved = load('promo', null);
    return PROMOS[saved] ? saved : null;
  });
  const set = useCallback((next) => {
    setCode(next);
    save('promo', next);
  }, []);
  return [code, set];
}
