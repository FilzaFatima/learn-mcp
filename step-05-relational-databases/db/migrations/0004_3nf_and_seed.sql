CREATE TABLE IF NOT EXISTS public.categories (
  org_id text NOT NULL,
  category_id text NOT NULL,
  name text NOT NULL,
  PRIMARY KEY (org_id, category_id),
  UNIQUE (org_id, name)
);

CREATE TABLE IF NOT EXISTS public.customers (
  org_id text NOT NULL,
  customer_id text NOT NULL,
  name text NOT NULL,
  email text NOT NULL,
  city text NOT NULL,
  PRIMARY KEY (org_id, customer_id),
  UNIQUE (org_id, email)
);

CREATE TABLE IF NOT EXISTS public.products (
  org_id text NOT NULL,
  product_id text NOT NULL,
  category_id text NOT NULL,
  name text NOT NULL,
  catalog_price_cents int NOT NULL CHECK (catalog_price_cents >= 0),
  PRIMARY KEY (org_id, product_id),
  UNIQUE (org_id, name),
  FOREIGN KEY (org_id, category_id) REFERENCES public.categories (org_id, category_id)
);

CREATE TABLE IF NOT EXISTS public.orders (
  org_id text NOT NULL,
  order_id text NOT NULL,
  customer_id text NOT NULL,
  order_date date NOT NULL,
  status text NOT NULL DEFAULT 'completed' CHECK (status IN ('pending', 'completed', 'cancelled')),
  PRIMARY KEY (org_id, order_id),
  FOREIGN KEY (org_id, customer_id) REFERENCES public.customers (org_id, customer_id)
);

CREATE TABLE IF NOT EXISTS public.order_items (
  org_id text NOT NULL,
  order_id text NOT NULL,
  product_id text NOT NULL,
  quantity int NOT NULL CHECK (quantity > 0),
  unit_price_cents int NOT NULL CHECK (unit_price_cents >= 0),
  PRIMARY KEY (org_id, order_id, product_id),
  FOREIGN KEY (org_id, order_id) REFERENCES public.orders (org_id, order_id),
  FOREIGN KEY (org_id, product_id) REFERENCES public.products (org_id, product_id)
);

-- Seed canonical 3NF rows for org_demo
INSERT INTO public.categories (org_id, category_id, name)
SELECT DISTINCT
  org_id,
  'CAT-' || LPAD(DENSE_RANK() OVER (PARTITION BY org_id ORDER BY category_name)::text, 2, '0'),
  category_name
FROM staging.order_items_2nf
ON CONFLICT (org_id, category_id) DO NOTHING;

INSERT INTO public.customers (org_id, customer_id, name, email, city)
SELECT DISTINCT ON (org_id, customer_id)
  org_id,
  customer_id,
  customer_name,
  customer_email,
  CASE WHEN customer_id = 'CUST-02' THEN 'Austin' ELSE customer_city END
FROM staging.orders_2nf
ORDER BY org_id, customer_id, order_date ASC
ON CONFLICT (org_id, customer_id) DO NOTHING;

INSERT INTO public.products (org_id, product_id, category_id, name, catalog_price_cents)
SELECT DISTINCT ON (i.org_id, i.product_name)
  i.org_id,
  'PROD-' || LPAD(DENSE_RANK() OVER (PARTITION BY i.org_id ORDER BY i.product_name)::text, 2, '0'),
  c.category_id,
  i.product_name,
  i.unit_price_cents
FROM staging.order_items_2nf i
JOIN public.categories c
  ON c.org_id = i.org_id AND c.name = i.category_name
ORDER BY i.org_id, i.product_name, i.unit_price_cents DESC
ON CONFLICT (org_id, product_id) DO NOTHING;

INSERT INTO public.orders (org_id, order_id, customer_id, order_date, status)
SELECT
  org_id,
  order_id,
  customer_id,
  order_date,
  'completed'
FROM staging.orders_2nf
ON CONFLICT (org_id, order_id) DO NOTHING;

INSERT INTO public.order_items (org_id, order_id, product_id, quantity, unit_price_cents)
SELECT
  i.org_id,
  i.order_id,
  p.product_id,
  SUM(i.quantity)::int,
  MAX(i.unit_price_cents)::int
FROM staging.order_items_2nf i
JOIN public.products p
  ON p.org_id = i.org_id AND p.name = i.product_name
GROUP BY i.org_id, i.order_id, p.product_id
ON CONFLICT (org_id, order_id, product_id) DO NOTHING;