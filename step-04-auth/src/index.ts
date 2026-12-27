import { requireMcpAuth } from "@better-auth/mcp";
import { createMcpHandler } from "agents/mcp/server";
import type { CallerContext } from "./auth-context.ts";
import { createAuth } from "./auth.ts";
import { createServer } from "./mcp-server.ts";
import { renderConsentPage, renderSignInPage } from "./ui/pages.ts";

interface MembershipLookupRow {
	userId: string;
	email: string;
	name: string | null;
	organizationId: string;
	role: string;
}

async function resolveCallerContext(
	db: D1Database,
	userId: string,
): Promise<CallerContext | null> {
	const row = await db
		.prepare(
			`SELECT
				u.id AS userId,
				u.email AS email,
				u.name AS name,
				m.organizationId AS organizationId,
				m.role AS role
			FROM user u
			JOIN member m ON m.userId = u.id
			WHERE u.id = ?
			ORDER BY m.createdAt ASC
			LIMIT 1`,
		)
		.bind(userId)
		.first<MembershipLookupRow>();

	if (!row) {
		return null;
	}

	return {
		userId: row.userId,
		email: row.email,
		name: row.name?.trim() || row.email,
		organizationId: row.organizationId,
		role: row.role === "admin" ? "admin" : "member",
	};
}

export default {
	async fetch(request, env, ctx) {
		const url = new URL(request.url);
		const origin = url.origin;
		const auth = createAuth(env, request.url);

		// RFC 9728 Protected Resource Metadata & RFC 8414 / OIDC Discovery
		if (
			url.pathname.startsWith("/.well-known/oauth-protected-resource") ||
			url.pathname.startsWith("/.well-known/oauth-authorization-server") ||
			url.pathname.startsWith("/.well-known/openid-configuration")
		) {
			return auth.handler(request);
		}

		// Better Auth OAuth 2.1 + CIMD + session routes
		if (url.pathname.startsWith("/api/auth/")) {
			return auth.handler(request);
		}

		// Minimal browser UI pages for OAuth login & consent
		if (url.pathname === "/sign-in" && request.method === "GET") {
			return renderSignInPage();
		}
		if (url.pathname === "/consent" && request.method === "GET") {
			return renderConsentPage(url);
		}

		// Protected MCP endpoint over Streamable HTTP
		if (url.pathname === "/mcp") {
			const protectedMcp = requireMcpAuth(
				auth,
				async (authedRequest, claims) => {
					const subject =
						typeof claims.sub === "string" ? claims.sub : undefined;
					if (!subject) {
						return Response.json(
							{
								jsonrpc: "2.0",
								error: {
									code: -32001,
									message: "Access token missing subject claim.",
								},
								id: null,
							},
							{ status: 401 },
						);
					}

					const caller = await resolveCallerContext(env.DB, subject);
					if (!caller) {
						return Response.json(
							{
								jsonrpc: "2.0",
								error: {
									code: -32003,
									message:
										"Authenticated user has no active company membership.",
								},
								id: null,
							},
							{ status: 403 },
						);
					}

					const mcpHandler = createMcpHandler(createServer, {
						authContext: { props: caller },
					});
					return mcpHandler(authedRequest, env, ctx);
				},
				{
					resource: `${origin}/mcp`,
					issuer: `${origin}/api/auth`,
					requiredScopes: ["mcp:tools"],
				},
			);

			return protectedMcp(request);
		}

		return new Response("Not Found", { status: 404 });
	},
} satisfies ExportedHandler<Env>;
