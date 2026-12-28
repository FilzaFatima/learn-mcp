CREATE SCHEMA IF NOT EXISTS staging;

CREATE TABLE IF NOT EXISTS staging.flat_sales (
row_id serial PRIMARY KEY,
org_id text NOT NULL,
order_id text NOT NULL,
order_date date NOT NULL,
customer_id text NOT NULL,
customer_name text NOT NULL,
customer_email text NOT NULL,
customer_city text NOT NULL,
product_names text NOT NULL,
category_names text NOT NULL,
unit_prices_cents text NOT NULL,
quantities text NOT NULL
);

INSERT INTO staging.flat_sales (
org_id, order_id, order_date, customer_id, customer_name, customer_email, customer_city,
product_names, category_names, unit_prices_cents, quantities
) VALUES
('org_demo', 'ORD-1001', '2026-01-12', 'CUST-01', 'Maya Lin', 'maya@northstar.example', 'Seattle', 'Ergo Mechanical Keyboard, USB-C 7-Port Hub', 'Peripherals, Accessories', '14900, 4900', '1, 2'),
('org_demo', 'ORD-1002', '2026-01-25', 'CUST-02', 'Carlos Vega', 'carlos@solis.example', 'Austin', '27-Inch 4K Monitor', 'Displays', '38900', '2'),
('org_demo', 'ORD-1003', '2026-02-08', 'CUST-03', 'Priya Nair', 'priya@kestrel.example', 'Chicago', 'Noise-Canceling Headset, Webcam 4K Pro', 'Audio, Video', '19900, 12900', '1, 1'),
('org_demo', 'ORD-1004', '2026-02-19', 'CUST-01', 'Maya Lin', 'maya@northstar.example', 'Seattle', 'Vertical Wireless Mouse', 'Peripherals', '7900', '3'),
('org_demo', 'ORD-1005', '2026-03-04', 'CUST-04', 'Liam OConnor', 'liam@harbor.example', 'Boston', 'Standing Desk Converter', 'Furniture', '27900', '1'),
('org_demo', 'ORD-1006', '2026-03-21', 'CUST-02', 'Carlos Vega', 'carlos@solis.example', 'Austin, TX', 'USB-C 7-Port Hub', 'Accessories', '4900', '4'),
('org_demo', 'ORD-1007', '2026-04-10', 'CUST-05', 'Hana Sato', 'hana@cedar.example', 'Denver', '27-Inch 4K Monitor, Monitor Arm Dual', 'Displays, Furniture', '38900, 11900', '1, 1'),
('org_demo', 'ORD-1008', '2026-05-14', 'CUST-03', 'Priya Nair', 'priya@kestrel.example', 'Chicago', 'Ergo Mechanical Keyboard', 'Peripherals', '14900', '2'),
('org_demo', 'ORD-1009', '2026-06-09', 'CUST-06', 'Noah Brooks', 'noah@mesa.example', 'Portland', 'Thunderbolt Dock Pro', 'Accessories', '24900', '2'),
('org_demo', 'ORD-1010', '2026-07-17', 'CUST-01', 'Maya Lin', 'maya@northstar.example', 'Seattle', '27-Inch 4K Monitor', 'Displays', '38900', '1'),
('org_demo', 'ORD-1011', '2026-08-22', 'CUST-04', 'Liam OConnor', 'liam@harbor.example', 'Boston', 'Noise-Canceling Headset', 'Audio', '19900', '3'),
('org_demo', 'ORD-1012', '2026-09-11', 'CUST-05', 'Hana Sato', 'hana@cedar.example', 'Denver', 'Webcam 4K Pro, USB-C 7-Port Hub', 'Video, Accessories', '12900, 4900', '2, 2'),
('org_demo', 'ORD-1013', '2026-10-05', 'CUST-02', 'Carlos Vega', 'carlos@solis.example', 'Austin, TX', 'Thunderbolt Dock Pro', 'Accessories', '24900', '1'),
('org_demo', 'ORD-1014', '2026-11-18', 'CUST-06', 'Noah Brooks', 'noah@mesa.example', 'Portland', 'Ergo Mechanical Keyboard, Vertical Wireless Mouse', 'Peripherals, Peripherals', '14900, 7900', '2, 2'),
('org_demo', 'ORD-1015', '2026-12-03', 'CUST-01', 'Maya Lin', 'maya@northstar.example', 'Seattle', 'Standing Desk Converter', 'Furniture', '27900', '2');
