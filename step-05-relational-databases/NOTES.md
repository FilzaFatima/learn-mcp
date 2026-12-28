https://workers.dev

# Step 05 â€” Relational Databases & Normalization (3NF Sales Analytics MCP Server)

## Architecture & Tenant Isolation
- **Auth & RBAC Database (Cloudflare D1):** `learn-mcp-step-05-auth` stores Better Auth users, OAuth 2.1 tokens, organizations, and member roles (`admin` vs `member`).
- **Business Sales Database (Neon Postgres):** Separated into `step-05-dev` (local development & Vitest) and `step-05` (production/grading), connected via `@neondatabase/serverless` over HTTPS.
- **Row-Level Organization Scoping:** Every business table uses a composite primary key starting with `org_id`, and all read-only tools scope queries strictly to `caller.organizationId` resolved from D1.

---

## Normalization Walkthrough (`flat_sales` -> 1NF -> 2NF -> 3NF)

1. **Unnormalized Spreadsheet (`staging.flat_sales` â€” 15 rows):**
   - Stores repeating comma-separated product lists in a single cell (5 of 15 rows contain multiple products) and duplicates customer attributes (`customer_name`, `customer_email`, `customer_city`) on every order row.
   - **Update Anomaly:** Customer `CUST-02` (Carlos Vega) appears as both `"Austin"` and `"Austin, TX"` across different order rows.
2. **First Normal Form (`staging.sales_1nf` â€” 20 atomic rows):**
   - Splits multi-item cells into one atomic product per row keyed by `(org_id, order_id, line_number)` so every column holds a single atomic value.
3. **Second Normal Form (`staging.orders_2nf` & `staging.order_items_2nf`):**
   - Removes partial dependencies on the composite key `(org_id, order_id, line_number)` by moving order-level attributes (`order_date`, `customer_id`, `customer_name`, `customer_email`, `customer_city`) into `orders_2nf` keyed by `(org_id, order_id)`.
4. **Third Normal Form (`public.categories`, `public.customers`, `public.products`, `public.orders`, `public.order_items`):**
   - Eliminates transitive dependencies (`customer_id -> name, email, city` and `product_id -> category_id -> category_name`) into dedicated master tables.
   - **Intentional Historical Copy:** `public.order_items.unit_price_cents` is deliberately preserved on each line item so future changes to `public.products.catalog_price_cents` never rewrite historical order revenue.

---

## Entity-Relationship Diagram (3NF Schema)

```mermaid
erDiagram
    CATEGORIES ||--o{ PRODUCTS : "classifies"
    CUSTOMERS ||--o{ ORDERS : "places"
    ORDERS ||--|{ ORDER_ITEMS : "contains"
    PRODUCTS ||--o{ ORDER_ITEMS : "ordered in"

    CATEGORIES {
        text org_id PK
        text category_id PK
        text name UK
    }

    CUSTOMERS {
        text org_id PK
        text customer_id PK
        text name
        text email UK
        text city
    }

    PRODUCTS {
        text org_id PK
        text product_id PK
        text category_id FK
        text name UK
        int catalog_price_cents
    }

    ORDERS {
        text org_id PK
        text order_id PK
        text customer_id FK
        date order_date
        text status
    }

    ORDER_ITEMS {
        text org_id PK
        text order_id PK,FK
        text product_id PK,FK
        int quantity
        int unit_price_cents
    }
```

---

## Verified Tool Outputs (Live Production Neon `step-05`)

- **Total Completed Revenue (2026):** **$5,974.00** across **15 orders** and **20 atomic order lines** (Average Order Value: **$398.27**).
- **Monthly Revenue Highlights:** Highest in **Jan 2026 ($1,025.00 across 2 orders)**; lowest in **Oct 2026 ($249.00 across 1 order)**.
- **Top Products by Revenue:**
  1. `27-Inch 4K Monitor` (Displays) â€” **$1,556.00** (4 units)
  2. `Standing Desk Converter` (Furniture) â€” **$837.00** (3 units)
  3. `Noise-Canceling Headset` (Audio) â€” **$796.00** (4 units)
  4. `Thunderbolt Dock Pro` (Accessories) â€” **$747.00** (3 units)
  5. `Ergo Mechanical Keyboard` (Peripherals) â€” **$745.00** (5 units; highest unit volume is `USB-C 7-Port Hub` at 8 units / $392.00)
- **Best Customers by Total Spend:**
  1. **Maya Lin** (`CUST-01`, Seattle) â€” **$1,431.00** (4 orders)
  2. **Carlos Vega** (`CUST-02`, Austin) â€” **$1,223.00** (3 orders)
  3. **Noah Brooks** (`CUST-04`, Denver) â€” **$954.00** (2 orders)
- **Design Comparison (`compare_designs`):** Confirmed 15 rows in `staging.flat_sales` (5 multi-item rows) normalized into 6 canonical customers, 15 orders, and 20 line items, resolving `CUST-02` Carlos Vega's conflicting `"Austin"` vs `"Austin, TX"` entries into a single canonical `"Austin"` row.

---

## Reflection
1. Separating auth state in Cloudflare D1 from normalized 3NF sales tables in Neon Postgres keeps OAuth session enforcement fast at the edge while giving analytics queries full relational integrity.
2. Composite `(org_id, ...)` primary and foreign keys prevent cross-tenant data leaks at the schema level, while fixed parameterized queries eliminate SQL injection risk.
3. Preserving `unit_price_cents` on `order_items` alongside `catalog_price_cents` on `products` demonstrates when intentional denormalization protects historical financial accuracy.