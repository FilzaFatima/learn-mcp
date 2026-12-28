import { env } from "cloudflare:workers";
import type { McpServer } from "@modelcontextprotocol/server";

import { z } from "zod";
import { requireCallerContext } from "../auth-context.ts";
import { withNeonClient } from "../db/neon.ts";
import type { NeonQueryClient } from "../db/neon.ts";

export const BUSINESS_QUESTIONS = [
	"monthly_revenue",
	"top_products",
	"best_customers",
	"revenue_by_category",
	"revenue_by_city",
	"order_count_by_month",
	"average_order_value",
	"top_products_by_units",
	"repeat_customers",
	"customer_order_history",
] as const;

export type BusinessQuestion = (typeof BUSINESS_QUESTIONS)[number];

const inputSchema = z.object({
	question: z
		.enum(BUSINESS_QUESTIONS)
		.describe("Named business question to run against the caller's normalized 3NF sales tables."),
	limit: z
		.number()
		.int()
		.min(1)
		.max(50)
		.default(10)
		.describe("Maximum rows to return for ranked or breakdown queries (1-50)."),
});

const outputSchema = z.object({
	organizationId: z.string(),
	question: z.enum(BUSINESS_QUESTIONS),
	title: z.string(),
	rows: z.array(z.record(z.string(), z.unknown())),
	rowCount: z.number().int(),
});

interface QueryResultSet {
	title: string;
	rows: Array<Record<string, unknown>>;
	lines: Array<string>;
}

function formatUsd(cents: number): string {
	return "$" + (cents / 100).toFixed(2);
}

async function executeQuestion(
	client: NeonQueryClient,
	orgId: string,
	question: BusinessQuestion,
	limit: number,
): Promise<QueryResultSet> {
	switch (question) {
		case "monthly_revenue": {
			const res = await client.query<{
				month: string;
				order_count: string;
				revenue_cents: string;
			}>(
				"SELECT TO_CHAR(DATE_TRUNC('month', o.order_date), 'YYYY-MM') AS month, COUNT(DISTINCT o.order_id)::text AS order_count, COALESCE(SUM(oi.quantity * oi.unit_price_cents), 0)::text AS revenue_cents FROM public.orders o JOIN public.order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id WHERE o.org_id = $1 AND o.status = 'completed' GROUP BY 1 ORDER BY 1 ASC",
				[orgId],
			);
			const rows = res.rows.map((r) => {
				const revenueCents = Number(r.revenue_cents);
				return {
					month: r.month,
					orderCount: Number(r.order_count),
					revenueCents,
					revenueUsd: formatUsd(revenueCents),
				};
			});
			return {
				title: "Monthly completed revenue",
				rows,
				lines: rows.map(
					(r) => "- " + r.month + ": " + r.revenueUsd + " across " + r.orderCount + " order(s)",
				),
			};
		}

		case "top_products": {
			const res = await client.query<{
				product_id: string;
				product_name: string;
				category_name: string;
				units_sold: string;
				revenue_cents: string;
			}>(
				"SELECT p.product_id, p.name AS product_name, c.name AS category_name, SUM(oi.quantity)::text AS units_sold, SUM(oi.quantity * oi.unit_price_cents)::text AS revenue_cents FROM public.order_items oi JOIN public.orders o ON o.org_id = oi.org_id AND o.order_id = oi.order_id JOIN public.products p ON p.org_id = oi.org_id AND p.product_id = oi.product_id JOIN public.categories c ON c.org_id = p.org_id AND c.category_id = p.category_id WHERE oi.org_id = $1 AND o.status = 'completed' GROUP BY p.product_id, p.name, c.name ORDER BY SUM(oi.quantity * oi.unit_price_cents) DESC, p.product_id ASC LIMIT $2",
				[orgId, limit],
			);
			const rows = res.rows.map((r) => {
				const revenueCents = Number(r.revenue_cents);
				return {
					productId: r.product_id,
					productName: r.product_name,
					categoryName: r.category_name,
					unitsSold: Number(r.units_sold),
					revenueCents,
					revenueUsd: formatUsd(revenueCents),
				};
			});
			return {
				title: "Top products by revenue",
				rows,
				lines: rows.map(
					(r) =>
						"- " +
						r.productName +
						" (" +
						r.categoryName +
						"): " +
						r.revenueUsd +
						" (" +
						r.unitsSold +
						" units)",
				),
			};
		}

		case "best_customers": {
			const res = await client.query<{
				customer_id: string;
				customer_name: string;
				city: string;
				order_count: string;
				total_spend_cents: string;
			}>(
				"SELECT cu.customer_id, cu.name AS customer_name, cu.city, COUNT(DISTINCT o.order_id)::text AS order_count, COALESCE(SUM(oi.quantity * oi.unit_price_cents), 0)::text AS total_spend_cents FROM public.customers cu JOIN public.orders o ON o.org_id = cu.org_id AND o.customer_id = cu.customer_id JOIN public.order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id WHERE cu.org_id = $1 AND o.status = 'completed' GROUP BY cu.customer_id, cu.name, cu.city ORDER BY SUM(oi.quantity * oi.unit_price_cents) DESC, cu.customer_id ASC LIMIT $2",
				[orgId, limit],
			);
			const rows = res.rows.map((r) => {
				const totalSpendCents = Number(r.total_spend_cents);
				return {
					customerId: r.customer_id,
					customerName: r.customer_name,
					city: r.city,
					orderCount: Number(r.order_count),
					totalSpendCents,
					totalSpendUsd: formatUsd(totalSpendCents),
				};
			});
			return {
				title: "Best customers by total spend",
				rows,
				lines: rows.map(
					(r) =>
						"- " +
						r.customerName +
						" (" +
						r.customerId +
						", " +
						r.city +
						"): " +
						r.totalSpendUsd +
						" across " +
						r.orderCount +
						" order(s)",
				),
			};
		}

		case "revenue_by_category": {
			const res = await client.query<{
				category_id: string;
				category_name: string;
				units_sold: string;
				revenue_cents: string;
			}>(
				"SELECT c.category_id, c.name AS category_name, SUM(oi.quantity)::text AS units_sold, SUM(oi.quantity * oi.unit_price_cents)::text AS revenue_cents FROM public.order_items oi JOIN public.orders o ON o.org_id = oi.org_id AND o.order_id = oi.order_id JOIN public.products p ON p.org_id = oi.org_id AND p.product_id = oi.product_id JOIN public.categories c ON c.org_id = p.org_id AND c.category_id = p.category_id WHERE oi.org_id = $1 AND o.status = 'completed' GROUP BY c.category_id, c.name ORDER BY SUM(oi.quantity * oi.unit_price_cents) DESC",
				[orgId],
			);
			const rows = res.rows.map((r) => {
				const revenueCents = Number(r.revenue_cents);
				return {
					categoryId: r.category_id,
					categoryName: r.category_name,
					unitsSold: Number(r.units_sold),
					revenueCents,
					revenueUsd: formatUsd(revenueCents),
				};
			});
			return {
				title: "Revenue by product category",
				rows,
				lines: rows.map(
					(r) => "- " + r.categoryName + ": " + r.revenueUsd + " (" + r.unitsSold + " units)",
				),
			};
		}

		case "revenue_by_city": {
			const res = await client.query<{
				city: string;
				customer_count: string;
				order_count: string;
				revenue_cents: string;
			}>(
				"SELECT cu.city, COUNT(DISTINCT cu.customer_id)::text AS customer_count, COUNT(DISTINCT o.order_id)::text AS order_count, COALESCE(SUM(oi.quantity * oi.unit_price_cents), 0)::text AS revenue_cents FROM public.customers cu JOIN public.orders o ON o.org_id = cu.org_id AND o.customer_id = cu.customer_id JOIN public.order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id WHERE cu.org_id = $1 AND o.status = 'completed' GROUP BY cu.city ORDER BY SUM(oi.quantity * oi.unit_price_cents) DESC, cu.city ASC",
				[orgId],
			);
			const rows = res.rows.map((r) => {
				const revenueCents = Number(r.revenue_cents);
				return {
					city: r.city,
					customerCount: Number(r.customer_count),
					orderCount: Number(r.order_count),
					revenueCents,
					revenueUsd: formatUsd(revenueCents),
				};
			});
			return {
				title: "Revenue by canonical customer city",
				rows,
				lines: rows.map(
					(r) =>
						"- " +
						r.city +
						": " +
						r.revenueUsd +
						" (" +
						r.customerCount +
						" customer(s), " +
						r.orderCount +
						" order(s))",
				),
			};
		}

		case "order_count_by_month": {
			const res = await client.query<{
				month: string;
				order_count: string;
				total_units: string;
			}>(
				"SELECT TO_CHAR(DATE_TRUNC('month', o.order_date), 'YYYY-MM') AS month, COUNT(DISTINCT o.order_id)::text AS order_count, COALESCE(SUM(oi.quantity), 0)::text AS total_units FROM public.orders o LEFT JOIN public.order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id WHERE o.org_id = $1 GROUP BY 1 ORDER BY 1 ASC",
				[orgId],
			);
			const rows = res.rows.map((r) => ({
				month: r.month,
				orderCount: Number(r.order_count),
				totalUnits: Number(r.total_units),
			}));
			return {
				title: "Order count by month",
				rows,
				lines: rows.map(
					(r) =>
						"- " + r.month + ": " + r.orderCount + " order(s), " + r.totalUnits + " total units",
				),
			};
		}

		case "average_order_value": {
			const res = await client.query<{
				order_count: string;
				total_revenue_cents: string;
				avg_order_value_cents: string;
			}>(
				"WITH order_totals AS (SELECT o.order_id, SUM(oi.quantity * oi.unit_price_cents) AS order_total_cents FROM public.orders o JOIN public.order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id WHERE o.org_id = $1 AND o.status = 'completed' GROUP BY o.order_id) SELECT COUNT(*)::text AS order_count, COALESCE(SUM(order_total_cents), 0)::text AS total_revenue_cents, COALESCE(ROUND(AVG(order_total_cents)), 0)::text AS avg_order_value_cents FROM order_totals",
				[orgId],
			);
			const r = res.rows[0] ?? {
				order_count: "0",
				total_revenue_cents: "0",
				avg_order_value_cents: "0",
			};
			const orderCount = Number(r.order_count);
			const totalRevenueCents = Number(r.total_revenue_cents);
			const avgOrderValueCents = Number(r.avg_order_value_cents);
			const rows = [
				{
					orderCount,
					totalRevenueCents,
					totalRevenueUsd: formatUsd(totalRevenueCents),
					avgOrderValueCents,
					avgOrderValueUsd: formatUsd(avgOrderValueCents),
				},
			];
			return {
				title: "Average completed order value",
				rows,
				lines: [
					"- Completed orders: " +
						orderCount +
						", Total revenue: " +
						formatUsd(totalRevenueCents) +
						", Average order value: " +
						formatUsd(avgOrderValueCents),
				],
			};
		}
		case "top_products_by_units": {
			const res = await client.query<{
				product_id: string;
				product_name: string;
				units_sold: string;
				revenue_cents: string;
			}>(
				"SELECT p.product_id, p.name AS product_name, SUM(oi.quantity)::text AS units_sold, SUM(oi.quantity * oi.unit_price_cents)::text AS revenue_cents FROM public.order_items oi JOIN public.orders o ON o.org_id = oi.org_id AND o.order_id = oi.order_id JOIN public.products p ON p.org_id = oi.org_id AND p.product_id = oi.product_id WHERE oi.org_id = $1 AND o.status = 'completed' GROUP BY p.product_id, p.name ORDER BY SUM(oi.quantity) DESC, p.product_id ASC LIMIT $2",
				[orgId, limit],
			);
			const rows = res.rows.map((r) => {
				const revenueCents = Number(r.revenue_cents);
				return {
					productId: r.product_id,
					productName: r.product_name,
					unitsSold: Number(r.units_sold),
					revenueCents,
					revenueUsd: formatUsd(revenueCents),
				};
			});
			return {
				title: "Top products by units sold",
				rows,
				lines: rows.map(
					(r) => "- " + r.productName + ": " + r.unitsSold + " units (" + r.revenueUsd + ")",
				),
			};
		}
		case "repeat_customers": {
			const res = await client.query<{
				customer_id: string;
				customer_name: string;
				city: string;
				order_count: string;
				total_spend_cents: string;
			}>(
				"SELECT cu.customer_id, cu.name AS customer_name, cu.city, COUNT(DISTINCT o.order_id)::text AS order_count, COALESCE(SUM(oi.quantity * oi.unit_price_cents), 0)::text AS total_spend_cents FROM public.customers cu JOIN public.orders o ON o.org_id = cu.org_id AND o.customer_id = cu.customer_id JOIN public.order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id WHERE cu.org_id = $1 AND o.status = 'completed' GROUP BY cu.customer_id, cu.name, cu.city HAVING COUNT(DISTINCT o.order_id) >= 2 ORDER BY COUNT(DISTINCT o.order_id) DESC, SUM(oi.quantity * oi.unit_price_cents) DESC",
				[orgId],
			);
			const rows = res.rows.map((r) => {
				const totalSpendCents = Number(r.total_spend_cents);
				return {
					customerId: r.customer_id,
					customerName: r.customer_name,
					city: r.city,
					orderCount: Number(r.order_count),
					totalSpendCents,
					totalSpendUsd: formatUsd(totalSpendCents),
				};
			});
			return {
				title: "Repeat customers (2+ completed orders)",
				rows,
				lines: rows.map(
					(r) =>
						"- " +
						r.customerName +
						" (" +
						r.customerId +
						", " +
						r.city +
						"): " +
						r.orderCount +
						" orders, " +
						r.totalSpendUsd,
				),
			};
		}
		case "customer_order_history": {
			const res = await client.query<{
				order_id: string;
				order_date: string;
				customer_id: string;
				customer_name: string;
				city: string;
				item_count: string;
				order_total_cents: string;
			}>(
				"SELECT o.order_id, TO_CHAR(o.order_date, 'YYYY-MM-DD') AS order_date, cu.customer_id, cu.name AS customer_name, cu.city, COUNT(oi.product_id)::text AS item_count, COALESCE(SUM(oi.quantity * oi.unit_price_cents), 0)::text AS order_total_cents FROM public.orders o JOIN public.customers cu ON cu.org_id = o.org_id AND cu.customer_id = o.customer_id JOIN public.order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id WHERE o.org_id = $1 GROUP BY o.order_id, o.order_date, cu.customer_id, cu.name, cu.city ORDER BY o.order_date DESC, o.order_id DESC LIMIT $2",
				[orgId, limit],
			);
			const rows = res.rows.map((r) => {
				const orderTotalCents = Number(r.order_total_cents);
				return {
					orderId: r.order_id,
					orderDate: r.order_date,
					customerId: r.customer_id,
					customerName: r.customer_name,
					city: r.city,
					itemCount: Number(r.item_count),
					orderTotalCents,
					orderTotalUsd: formatUsd(orderTotalCents),
				};
			});
			return {
				title: "Customer order history",
				rows,
				lines: rows.map(
					(r) =>
						"- " +
						r.orderId +
						" (" +
						r.orderDate +
						") â€” " +
						r.customerName +
						" (" +
						r.city +
						"): " +
						r.itemCount +
						" line(s), " +
						r.orderTotalUsd,
				),
			};
		}
	}
}
export function registerAnswerBusinessQuestion(server: McpServer): void {
	server.registerTool(
		"answer_business_question",
		{
			title: "Answer sales business question",
			description:
				"Run a fixed, parameterized read-only analytics query against the caller's normalized 3NF PostgreSQL sales tables. Supports 10 named business questions scoped strictly to the authenticated organization.",
			inputSchema,
			outputSchema,
			annotations: {
				readOnlyHint: true,
				destructiveHint: false,
				openWorldHint: false,
			},
		},
		async ({ question, limit }) => {
			const caller = requireCallerContext();
			const result = await withNeonClient(env, (client) =>
				executeQuestion(client, caller.organizationId, question, limit),
			);
			const text =
				result.rows.length === 0
					? result.title +
						" (org: " +
						caller.organizationId +
						"): No sales rows found for this organization."
					: result.title + " (org: " + caller.organizationId + "):\n" + result.lines.join("\n");
			return {
				content: [{ type: "text", text }],
				structuredContent: {
					organizationId: caller.organizationId,
					question,
					title: result.title,
					rows: result.rows,
					rowCount: result.rows.length,
				},
			};
		},
	);
}
