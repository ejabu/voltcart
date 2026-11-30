// Neon serverless Postgres. The Pool speaks the Postgres protocol over
// WebSockets (Node 22+ has a global WebSocket), which supports interactive
// transactions: needed to lock variant rows, check stock and decrement it
// atomically when an order is placed.
import { Pool } from '@neondatabase/serverless';
import { getMigrations } from 'better-auth/db/migration';
import { products as seedProducts } from './seed-products.js';

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set. Add your Neon connection string to .env (see .env.example).');
  process.exit(1);
}

export const pool = new Pool({ connectionString: process.env.DATABASE_URL });
// Neon suspends idle computes and drops their connections. An idle client's
// error is emitted on the pool; without a listener it would crash the process.
pool.on('error', (err) => console.error('Idle database client error:', err.message));

// numeric -> float8 so the JSON has numbers, not strings; camelCase for the client.
export const VARIANT_COLUMNS = `
  v.id, v.product_id AS "productId", v.sku, v.options, v.price::float8 AS price,
  v.compare_at::float8 AS "compareAt", v.stock`;

export async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// Idempotent: runs on every boot. Creates tables if missing, applies
// one-off data migrations, and seeds the catalog once. Make all schema
// changes here (CREATE ... IF NOT EXISTS, ALTER ... ADD COLUMN IF NOT EXISTS),
// not in separate migration files.
//
// authOptions: the Better Auth config. Its tables ("user", session,
// account, verification) are created or extended first by Better Auth's
// own diffing migrator, because orders.user_id references "user".
export async function migrate(authOptions) {
  const { runMigrations } = await getMigrations(authOptions);
  await runMigrations();

  await pool.query(`
    CREATE TABLE IF NOT EXISTS products (
      id            text PRIMARY KEY,
      name          text NOT NULL,
      brand         text NOT NULL,
      category      text NOT NULL,
      description   text NOT NULL DEFAULT '',
      emoji         text,
      color         text,
      rating        numeric(2,1) NOT NULL DEFAULT 0 CHECK (rating BETWEEN 0 AND 5),
      featured      boolean NOT NULL DEFAULT false,
      features      jsonb NOT NULL DEFAULT '[]',
      option_names  jsonb NOT NULL DEFAULT '[]',
      active        boolean NOT NULL DEFAULT true,
      created_at    timestamptz NOT NULL DEFAULT now()
    );

    -- One purchasable SKU. Stock lives here, so locking variant rows is
    -- what serialises concurrent orders for the same item.
    CREATE TABLE IF NOT EXISTS product_variants (
      id             text PRIMARY KEY,
      product_id     text NOT NULL REFERENCES products(id),
      sku            text NOT NULL UNIQUE,
      options        jsonb NOT NULL DEFAULT '{}',
      price          numeric(10,2) NOT NULL CHECK (price >= 0),
      compare_at     numeric(10,2) CHECK (compare_at IS NULL OR compare_at >= 0),
      stock          integer NOT NULL CHECK (stock >= 0),
      initial_stock  integer NOT NULL CHECK (initial_stock >= 0),
      position       integer NOT NULL DEFAULT 0,
      active         boolean NOT NULL DEFAULT true
    );
    CREATE INDEX IF NOT EXISTS product_variants_product_idx ON product_variants (product_id, position);

    CREATE TABLE IF NOT EXISTS orders (
      id            text PRIMARY KEY,
      customer_id   text NOT NULL,
      user_id       text REFERENCES "user"(id) ON DELETE SET NULL,
      status        text NOT NULL DEFAULT 'placed' CHECK (status IN ('placed', 'cancelled')),
      shipping      jsonb NOT NULL,
      payment       jsonb NOT NULL DEFAULT '{}',
      totals        jsonb NOT NULL,
      promo_code    text,
      created_at    timestamptz NOT NULL DEFAULT now(),
      cancelled_at  timestamptz
    );
    -- Signed-in shoppers own orders by user_id; guests by the anonymous
    -- browser id (customer_id) while user_id is null.
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS user_id text REFERENCES "user"(id) ON DELETE SET NULL;
    CREATE INDEX IF NOT EXISTS orders_customer_idx ON orders (customer_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS orders_user_idx ON orders (user_id, created_at DESC) WHERE user_id IS NOT NULL;

    -- product_name, variant_label, sku and unit_price are snapshots taken
    -- at purchase time, so later catalog edits don't rewrite past orders.
    CREATE TABLE IF NOT EXISTS order_items (
      order_id       text NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      line_no        integer NOT NULL,
      variant_id     text NOT NULL REFERENCES product_variants(id),
      product_id     text NOT NULL REFERENCES products(id),
      product_name   text NOT NULL,
      variant_label  text NOT NULL,
      sku            text NOT NULL,
      unit_price     numeric(10,2) NOT NULL CHECK (unit_price >= 0),
      qty            integer NOT NULL CHECK (qty > 0),
      PRIMARY KEY (order_id, line_no),
      UNIQUE (order_id, variant_id)
    );
  `);

  // One-off data migrations go here, each guarded so it is a no-op once
  // applied (check information_schema first, run inside withTransaction).

  const { rows } = await pool.query('SELECT count(*)::int AS n FROM products');
  if (rows[0].n === 0) {
    await withTransaction(async (db) => {
      await db.query(
        `INSERT INTO products (id, name, brand, category, description, emoji, color, rating, featured, features, option_names)
         SELECT id, name, brand, category, description, emoji, color, rating, featured, features, "optionNames"
         FROM jsonb_to_recordset($1::jsonb) AS p(
           id text, name text, brand text, category text, description text, emoji text, color text,
           rating numeric, featured boolean, features jsonb, "optionNames" jsonb)`,
        [JSON.stringify(seedProducts)]
      );
      const variants = seedProducts.flatMap((p) => p.variants.map((v, i) => ({ ...v, productId: p.id, position: i })));
      await db.query(
        `INSERT INTO product_variants (id, product_id, sku, options, price, compare_at, stock, initial_stock, position)
         SELECT id, "productId", sku, options, price, "compareAt", stock, stock, position
         FROM jsonb_to_recordset($1::jsonb) AS v(
           id text, "productId" text, sku text, options jsonb, price numeric, "compareAt" numeric,
           stock int, position int)`,
        [JSON.stringify(variants)]
      );
      console.log(`Seeded ${seedProducts.length} products with ${variants.length} variants.`);
    });
  }
}
