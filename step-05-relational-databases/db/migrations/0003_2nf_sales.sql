CREATE TABLE IF NOT EXISTS staging.orders_2nf (
org_id text NOT NULL,
order_id text NOT NULL,
order_date date NOT NULL,
customer_id text NOT NULL,
customer_name text NOT NULL,
customer_email text NOT NULL,
customer_city text NOT NULL,
PRIMARY KEY (org_id, order_id)
);

CREATE TABLE IF NOT EXISTS staging.order_items_2nf (
org_id text NOT NULL,
order_id text NOT NULL,
line_number int NOT NULL CHECK (line_number > 0),
product_name text NOT NULL,
category_name text NOT NULL,
unit_price_cents int NOT NULL CHECK (unit_price_cents >= 0),
quantity int NOT NULL CHECK (quantity > 0),
PRIMARY KEY (org_id, order_id, line_number),
FOREIGN KEY (org_id, order_id) REFERENCES staging.orders_2nf (org_id, order_id)
);

INSERT INTO staging.orders_2nf (
org_id, order_id, order_date, customer_id, customer_name, customer_email, customer_city
)
SELECT DISTINCT ON (org_id, order_id)
org_id, order_id, order_date, customer_id, customer_name, customer_email, customer_city
FROM staging.sales_1nf
ORDER BY org_id, order_id, line_number;

INSERT INTO staging.order_items_2nf (
org_id, order_id, line_number, product_name, category_name, unit_price_cents, quantity
)
SELECT
org_id, order_id, line_number, product_name, category_name, unit_price_cents, quantity
FROM staging.sales_1nf;
