import { env } from "cloudflare:workers";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { requireCallerContext } from "../auth-context.ts";
import { withNeonClient } from "../db/neon.ts";

const TARGET_TABLES = ["categories", "customers", "products", "orders", "order_items"] as const;

const inputSchema = z.object({});

const columnInfoSchema = z.object({
	name: z.string(),
	dataType: z.string(),
	nullable: z.boolean(),
	defaultValue: z.string().nullable(),
});

const foreignKeySchema = z.object({
	columns: z.array(z.string()),
	referencesTable: z.string(),
	referencesColumns: z.array(z.string()),
});

const tableInfoSchema = z.object({
	table: z.string(),
	description: z.string(),
	columns: z.array(columnInfoSchema),
	primaryKey: z.array(z.string()),
	foreignKeys: z.array(foreignKeySchema),
});

const outputSchema = z.object({
	schema: z.string(),
	tenantIsolationKey: z.string(),
	tables: z.array(tableInfoSchema),
});

const TABLE_DESCRIPTIONS: Record<string, string> = {
	categories: "Canonical product categories scoped per organization.",
	customers:
		"Canonical customer master records (one row per customer per organization; eliminates city spelling drift).",
	products: "Product catalog linked to categories, storing current catalog_price_cents.",
	orders: "Order headers linked to customers with order_date and lifecycle status.",
	order_items:
		"Atomic line items linking orders and products; preserves historical unit_price_cents at purchase time.",
};

interface RawColumnRow {
	table_name: string;
	column_name: string;
	data_type: string;
	is_nullable: string;
	column_default: string | null;
}

interface RawPkRow {
	table_name: string;
	column_name: string;
}

interface RawFkRow {
	constraint_name: string;
	table_name: string;
	column_name: string;
	foreign_table_name: string;
	foreign_column_name: string;
}

export function registerDescribeSchema(server: McpServer): void {
	server.registerTool(
		"describe_schema",
		{
			title: "Describe normalized sales schema",
			description:
				"Inspect the normalized 3NF PostgreSQL sales schema (tables, columns, data types, nullability, primary keys, and foreign keys). Read-only metadata inspection; returns no sample rows.",
			inputSchema,
			outputSchema,
			annotations: {
				readOnlyHint: true,
				destructiveHint: false,
				openWorldHint: false,
			},
		},
		async () => {
			requireCallerContext();

			const tables = await withNeonClient(env, async (client) => {
				const colRes = await client.query<RawColumnRow>(
					[
						"SELECT table_name, column_name, data_type, is_nullable, column_default",
						"FROM information_schema.columns",
						"WHERE table_schema = 'public' AND table_name IN ($1, $2, $3, $4, $5)",
						"ORDER BY table_name, ordinal_position",
					].join(" "),
					[...TARGET_TABLES],
				);

				const pkRes = await client.query<RawPkRow>(
					[
						"SELECT tc.table_name, kcu.column_name",
						"FROM information_schema.table_constraints tc",
						"JOIN information_schema.key_column_usage kcu",
						"  ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema",
						"WHERE tc.table_schema = 'public' AND tc.constraint_type = 'PRIMARY KEY' AND tc.table_name IN ($1, $2, $3, $4, $5)",
						"ORDER BY tc.table_name, kcu.ordinal_position",
					].join(" "),
					[...TARGET_TABLES],
				);

				const fkRes = await client.query<RawFkRow>(
					[
						"SELECT tc.constraint_name, tc.table_name, kcu.column_name, ccu.table_name AS foreign_table_name, ccu.column_name AS foreign_column_name",
						"FROM information_schema.table_constraints tc",
						"JOIN information_schema.key_column_usage kcu",
						"  ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema",
						"JOIN information_schema.constraint_column_usage ccu",
						"  ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema",
						"WHERE tc.table_schema = 'public' AND tc.constraint_type = 'FOREIGN KEY' AND tc.table_name IN ($1, $2, $3, $4, $5)",
						"ORDER BY tc.table_name, tc.constraint_name, kcu.ordinal_position",
					].join(" "),
					[...TARGET_TABLES],
				);

				return TARGET_TABLES.map((tableName) => {
					const columns = colRes.rows
						.filter((r) => r.table_name === tableName)
						.map((r) => ({
							name: r.column_name,
							dataType: r.data_type,
							nullable: r.is_nullable === "YES",
							defaultValue: r.column_default,
						}));

					const primaryKey = pkRes.rows
						.filter((r) => r.table_name === tableName)
						.map((r) => r.column_name);

					const fkMap = new Map<
						string,
						{
							columns: Array<string>;
							referencesTable: string;
							referencesColumns: Array<string>;
						}
					>();
					for (const row of fkRes.rows.filter((r) => r.table_name === tableName)) {
						const entry = fkMap.get(row.constraint_name) ?? {
							columns: [],
							referencesTable: row.foreign_table_name,
							referencesColumns: [],
						};
						if (!entry.columns.includes(row.column_name)) {
							entry.columns.push(row.column_name);
						}
						if (!entry.referencesColumns.includes(row.foreign_column_name)) {
							entry.referencesColumns.push(row.foreign_column_name);
						}
						fkMap.set(row.constraint_name, entry);
					}

					return {
						table: tableName,
						description: TABLE_DESCRIPTIONS[tableName] ?? "",
						columns,
						primaryKey,
						foreignKeys: [...fkMap.values()],
					};
				});
			});

			const summaryLines = tables.map((t) => {
				const cols = t.columns
					.map((c) => c.name + " (" + c.dataType + (c.nullable ? "" : " NOT NULL") + ")")
					.join(", ");
				const fks =
					t.foreignKeys.length > 0
						? " | FKs: " +
							t.foreignKeys
								.map(
									(fk) =>
										"(" +
										fk.columns.join(", ") +
										") -> " +
										fk.referencesTable +
										"(" +
										fk.referencesColumns.join(", ") +
										")",
								)
								.join("; ")
						: "";
				return (
					"- public." +
					t.table +
					" [PK: " +
					t.primaryKey.join(", ") +
					"]" +
					fks +
					"\n  Columns: " +
					cols
				);
			});

			return {
				content: [
					{
						type: "text",
						text: "Normalized 3NF Sales Schema (tenant key: org_id):\n" + summaryLines.join("\n"),
					},
				],
				structuredContent: {
					schema: "public",
					tenantIsolationKey: "org_id",
					tables,
				},
			};
		},
	);
}
