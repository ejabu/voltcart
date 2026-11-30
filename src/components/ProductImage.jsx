// Placeholder product art: the product's emoji on its brand color.
export default function ProductImage({ emoji, color, size = '', children }) {
  return (
    <div className={`product-image ${size}`} style={{ background: color ?? 'var(--primary-soft)' }}>
      <span className="product-emoji" aria-hidden="true">{emoji ?? '📦'}</span>
      {children}
    </div>
  );
}
