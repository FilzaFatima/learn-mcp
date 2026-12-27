import { env } from "cloudflare:workers";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { memberRoleSchema, requireCallerContext } from "../auth-context.ts";

const inputSchema = z.object({});

const memberEntrySchema = z.object({
	userId: z.string(),
	name: z.string(),
	email: z.string(),
	role: memberRoleSchema,
	joinedAt: z.string(),
});

const outputSchema = z.object({
	organizationId: z.string(),
	organizationName: z.string(),
	members: z.array(memberEntrySchema),
	total: z.number().int(),
});

interface MemberRow {
	userId: string;
	name: string | null;
	email: string;
	role: string;
	createdAt: number | string;
	organizationName: string;
}

export function registerListCompanyMembers(server: McpServer): void {
	server.registerTool(
		"list_company_members",
		{
			title: "List company members",
			description:
				"List all members and roles in the current user's company. Restricted to users with the 'admin' role; non-admin 'member' callers receive an authorization error.",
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
			if (caller.role !== "admin") {
				return {
					isError: true,
					content: [
						{
							type: "text",
							text: `Access denied: only company admins can call list_company_members (your current role is '${caller.role}').`,
						},
					],
				};
			}

			const { results } = await env.DB.prepare(
				`SELECT
					m.userId AS userId,
					u.name AS name,
					u.email AS email,
					m.role AS role,
					m.createdAt AS createdAt,
					o.name AS organizationName
				FROM member m
				JOIN user u ON u.id = m.userId
				JOIN organization o ON o.id = m.organizationId
				WHERE m.organizationId = ?
				ORDER BY m.createdAt ASC`,
			)
				.bind(caller.organizationId)
				.all<MemberRow>();

			const rows = results ?? [];
			const organizationName =
				rows[0]?.organizationName ?? caller.organizationId;

			const members = rows.map((row) => ({
				userId: row.userId,
				name: row.name?.trim() || row.email,
				email: row.email,
				role: row.role === "admin" ? ("admin" as const) : ("member" as const),
				joinedAt:
					typeof row.createdAt === "number"
						? new Date(row.createdAt).toISOString()
						: String(row.createdAt),
			}));

			const lines = members.map(
				(m) => `- ${m.name} <${m.email}> — role: ${m.role}`,
			);
			const text =
				members.length === 0
					? `No members found for ${organizationName}.`
					: `${organizationName} has ${members.length} member(s):\n${lines.join("\n")}`;

			return {
				content: [{ type: "text", text }],
				structuredContent: {
					organizationId: caller.organizationId,
					organizationName,
					members,
					total: members.length,
				},
			};
		},
	);
}
