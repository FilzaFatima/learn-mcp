CREATE TABLE IF NOT EXISTS staging.sales_1nf (
org_id text NOT NULL,
order_id text NOT NULL,
line_number int NOT NULL CHECK (line_number > 0),
order_date date NOT NULL,
customer_id text NOT NULL,
customer_name text NOT NULL,
customer_email text NOT NULL,
customer_city text NOT NULL,
product_name text NOT NULL,
category_name text NOT NULL,
unit_price_cents int NOT NULL CHECK (unit_price_cents >= 0),
quantity int NOT NULL CHECK (quantity > 0),
PRIMARY KEY (org_id, order_id, line_number)
);

INSERT INTO staging.sales_1nf (
org_id, order_id, line_number, order_date, customer_id, customer_name, customer_email, customer_city,
product_name, category_name, unit_price_cents, quantity
)
SELECT
f.org_id,
f.order_id,
u.ordinality::int AS line_number,
f.order_date,
f.customer_id,
f.customer_name,
f.customer_email,
f.customer_city,
btrim(u.product_name),
btrim(u.category_name),
btrim(u.unit_price_cents)::int,
btrim(u.quantity)::int
FROM staging.flat_sales f
CROSS JOIN LATERAL unnest(
string_to_array(f.product_names, ','),
string_to_array(f.category_names, ','),
string_to_array(f.unit_prices_cents, ','),
string_to_array(f.quantities, ',')
) WITH ORDINALITY AS u(product_name, category_name, unit_price_cents, quantity, ordinality);
