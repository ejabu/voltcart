import { STORE } from '../config/domain';
import { FREE_SHIPPING_OVER, formatPrice } from '../utils/pricing';

export default function Footer() {
  return (
    <footer className="footer">
      <div className="container footer-inner">
        <span>© {new Date().getFullYear()} {STORE.appName} · Demo store, no real payments</span>
        <span>Free shipping on orders over {formatPrice(FREE_SHIPPING_OVER)}</span>
      </div>
    </footer>
  );
}
