import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { getCategories, getProducts } from '../services/api';
import { STORE } from '../config/domain';
import ProductCard from '../components/ProductCard';
import Spinner from '../components/Spinner';

const SORT_OPTIONS = [
  ['featured', 'Featured'],
  ['price-asc', 'Price: low to high'],
  ['price-desc', 'Price: high to low'],
  ['rating', 'Top rated'],
  ['name', 'Name'],
];

export default function Home() {
  const [params, setParams] = useSearchParams();
  const search = params.get('q') ?? '';
  const category = params.get('category') ?? '';
  const sort = params.get('sort') ?? 'featured';

  const categories = useQuery({ queryKey: ['categories'], queryFn: getCategories });
  const products = useQuery({
    queryKey: ['products', { search, category, sort }],
    queryFn: () => getProducts({ search, category, sort }),
    placeholderData: (prev) => prev,
  });

  const setParam = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next);
  };

  return (
    <>
      {!search && !category && (
        <section className="hero">
          <div>
            <h1>New tech, delivered fast.</h1>
            <p>{STORE.tagline}</p>
          </div>
          <span className="hero-emoji" aria-hidden="true">{STORE.emoji}</span>
        </section>
      )}

      <div className="toolbar">
        <div className="chips" role="tablist" aria-label="Categories">
          <button type="button" className={`chip${!category ? ' active' : ''}`} onClick={() => setParam('category', '')}>All</button>
          {(categories.data ?? []).map((c) => (
            <button key={c} type="button" className={`chip${category === c ? ' active' : ''}`} onClick={() => setParam('category', c)}>
              {c}
            </button>
          ))}
        </div>
        <label className="field inline">
          <span className="muted small">Sort</span>
          <select value={sort} onChange={(e) => setParam('sort', e.target.value === 'featured' ? '' : e.target.value)}>
            {SORT_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
      </div>

      {search && <p className="muted">Results for “{search}”</p>}

      {products.isPending ? (
        <Spinner label="Loading products…" />
      ) : products.isError ? (
        <p className="error banner">{products.error.message}</p>
      ) : products.data.length === 0 ? (
        <div className="empty">
          <p className="empty-emoji">🔎</p>
          <h2>No products match</h2>
          <button type="button" className="btn" onClick={() => setParams({})}>Clear filters</button>
        </div>
      ) : (
        <div className="grid">
          {products.data.map((p) => <ProductCard key={p.id} product={p} />)}
        </div>
      )}
    </>
  );
}
