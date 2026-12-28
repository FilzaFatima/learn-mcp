import { env } from "cloudflare:workers";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { requireCallerContext } from "../auth-context.ts";
import { withNeonClient } from "../db/neon.ts";

const inputSchema = z.object({});

const cityAnomalySchema = z.object({
	customerId: z.string(),
	customerName: z.string(),
	flatSalesCities: z.array(z.string()),
	normalizedCity: z.string().nullable(),
});

const outputSchema = z.object({
	organizationId: z.string(),
	flatSalesRowCount: z.number().int(),
	multiItemSpreadsheetRows: z.number().int(),
	normalizedOrderCount: z.number().int(),
	normalizedOrderItemCount: z.number().int(),
	normalizedCustomerCount: z.number().int(),
	cityDriftAnomalies: z.array(cityAnomalySchema),
	explanation: z.string(),
});

interface CountRow {
	flat_rows: string;
	multi_item_rows: string;
}

interface NormCountRow {
	order_count: string;
	order_item_count: string;
	customer_count: string;
}

interface DriftRow {
	customer_id: string;
	customer_name: string;
	flat_cities: Array<string>;
	normalized_city: string | null;
}

export function registerCompareDesigns(server: McpServer): void {
	server.registerTool(
		"compare_designs",
		{
			title: "Compare flat spreadsheet vs 3NF schema",
			description:
				"Compare staging.flat_sales against the normalized 3NF tables for the caller's organization to surface repeating-group rows and update anomalies (such as a customer appearing under two city spellings).",
			inputSchema,
			outputSchema,
			annotations: {
				readOnlyHint: true,
				destructiveHint: false,
				openWorldHint: false,
			},
		},
		async () => {
			const caller = requireCallerContext();

			const comparison = await withNeonClient(env, async (client) => {
				const flatRes = await client.query<CountRow>(
					"SELECT COUNT(*)::text AS flat_rows, COUNT(*) FILTER (WHERE product_names LIKE '%,%')::text AS multi_item_rows FROM staging.flat_sales WHERE org_id = $1",
					[caller.organizationId],
				);

				const normRes = await client.query<NormCountRow>(
					"SELECT (SELECT COUNT(*) FROM public.orders WHERE org_id = $1)::text AS order_count, (SELECT COUNT(*) FROM public.order_items WHERE org_id = $1)::text AS order_item_count, (SELECT COUNT(*) FROM public.customers WHERE org_id = $1)::text AS customer_count",
					[caller.organizationId],
				);

				const driftRes = await client.query<DriftRow>(
					[
						"SELECT f.customer_id, MIN(f.customer_name) AS customer_name,",
						"ARRAY_AGG(DISTINCT f.customer_city ORDER BY f.customer_city) AS flat_cities,",
						"MAX(c.city) AS normalized_city",
						"FROM staging.flat_sales f",
						"LEFT JOIN public.customers c ON c.org_id = f.org_id AND c.customer_id = f.customer_id",
						"WHERE f.org_id = $1",
						"GROUP BY f.customer_id",
						"HAVING COUNT(DISTINCT f.customer_city) > 1",
						"ORDER BY f.customer_id ASC",
					].join(" "),
					[caller.organizationId],
				);

				const flatRow = flatRes.rows[0] ?? {
					flat_rows: "0",
					multi_item_rows: "0",
				};
				const normRow = normRes.rows[0] ?? {
					order_count: "0",
					order_item_count: "0",
					customer_count: "0",
				};

				const anomalies = driftRes.rows.map((r) => ({
					customerId: r.customer_id,
					customerName: r.customer_name,
					flatSalesCities: r.flat_cities,
					normalizedCity: r.normalized_city,
				}));

				return {
					flatSalesRowCount: Number(flatRow.flat_rows),
					multiItemSpreadsheetRows: Number(flatRow.multi_item_rows),
					normalizedOrderCount: Number(normRow.order_count),
					normalizedOrderItemCount: Number(normRow.order_item_count),
					normalizedCustomerCount: Number(normRow.customer_count),
					cityDriftAnomalies: anomalies,
				};
			});

			const anomalyText =
				comparison.cityDriftAnomalies.length === 0
					? "No city-drift anomalies found for this organization."
					: comparison.cityDriftAnomalies
							.map(
								(a) =>
									"- " +
									a.customerId +
									" (" +
									a.customerName +
									") has " +
									a.flatSalesCities.length +
									" conflicting cities in staging.flat_sales (" +
									a.flatSalesCities.map((c) => '"' + c + '"').join(" vs ") +
									') because customer_city was duplicated on every order row; 3NF public.customers stores one canonical city: "' +
									(a.normalizedCity ?? "N/A") +
									'".',
							)
							.join("\n");

			const explanation =
				"In staging.flat_sales (" +
				comparison.flatSalesRowCount +
				" rows, including " +
				comparison.multiItemSpreadsheetRows +
				" comma-separated multi-item rows), customer attributes were repeated on every order, causing update anomalies when a city was entered inconsistently. Normalizing into 1NF -> 2NF -> 3NF produced " +
				comparison.normalizedCustomerCount +
				" canonical customers, " +
				comparison.normalizedOrderCount +
				" orders, and " +
				comparison.normalizedOrderItemCount +
				" atomic order_items.\n" +
				anomalyText;

			return {
				content: [{ type: "text", text: explanation }],
				structuredContent: {
					organizationId: caller.organizationId,
					...comparison,
					explanation,
				},
			};
		},
	);
}
