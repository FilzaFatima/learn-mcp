import { betterAuth } from "better-auth";
import { jwt, organization } from "better-auth/plugins";
import { mcp } from "@better-auth/mcp";
import { cimd } from "@better-auth/cimd";
import type { CimdOptions } from "@better-auth/cimd";
import { SqliteDialect } from "kysely";

type FetchClientMetadataResource = NonNullable<CimdOptions["fetchClientMetadataResource"]>;

// Blocked RFC 6890 / private / loopback / link-local IP ranges for SSRF protection
function isBlockedHost(hostname: string): boolean {
	const host = hostname.toLowerCase().replaceAll(/^\[|\]$/g, "");
	if (
		host === "localhost" ||
		host.endsWith(".localhost") ||
		host.endsWith(".local") ||
		host === "0.0.0.0" ||
		host === "::1" ||
		host === "::"
	) {
		return true;
	}

	// IPv4 private/special ranges: 127.0.0.0/8, 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, 169.254.0.0/16, 100.64.0.0/10
	const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
	if (ipv4) {
		const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
		if (
			a === 0 ||
			a === 10 ||
			a === 127 ||
			(a === 100 && b >= 64 && b <= 127) ||
			(a === 169 && b === 254) ||
			(a === 172 && b >= 16 && b <= 31) ||
			(a === 192 && b === 168) ||
			a >= 224
		) {
			return true;
		}
	}
	// IPv6 unique local (fc00::/7) and link-local (fe80::/10)
	if (/^(fc|fd|fe[89ab])/i.test(host)) {
		return true;
	}
	return false;
}

/**
 * Workers-safe CIMD metadata fetcher:
 * - Enforces HTTPS and blocks RFC 6890 / private / loopback hosts
 * - Refuses all HTTP redirects (301, 302, 303, 307, 308) with redirect: "manual"
 * - Allows 304 Not Modified through so If-None-Match cache revalidation works
 */
export const workersFetchClientMetadata: FetchClientMetadataResource = async (input, init) => {
	const req = new Request(input, init);
	const url = new URL(req.url);
	if (url.protocol !== "https:") {
		throw new Error("CIMD client_id URL must use https.");
	}
	if (isBlockedHost(url.hostname)) {
		throw new Error(`CIMD host is not allowed: ${url.hostname}`);
	}

	const headers = new Headers(req.headers);
	headers.set("Accept", "application/json");

	const response = await fetch(url.toString(), {
		method: "GET",
		headers,
		redirect: "manual",
	});

	if (
		response.status === 301 ||
		response.status === 302 ||
		response.status === 303 ||
		response.status === 307 ||
		response.status === 308
	) {
		throw new Error(`CIMD metadata fetch refused HTTP redirect (${response.status}).`);
	}

	return response;
};

export interface AuthEnv {
	DB?: D1Database;
	BETTER_AUTH_SECRET?: string;
	BETTER_AUTH_URL?: string;
}

interface NodeSqliteStatement {
	all: (...params: ReadonlyArray<unknown>) => Array<unknown>;
	iterate: (...params: ReadonlyArray<unknown>) => IterableIterator<unknown>;
	run: (...params: ReadonlyArray<unknown>) => {
		changes: number | bigint;
		lastInsertRowid: number | bigint;
	};
}

interface NodeSqliteDatabase {
	close: () => void;
	prepare: (sql: string) => NodeSqliteStatement;
}

function resolveDatabase(authEnv: AuthEnv): D1Database {
	if (authEnv.DB) {
		return authEnv.DB;
	}
	// Used only by `npx auth generate` in Node.js; hidden from Vite's Workers bundle
	const loadNodeSqlite = new Function(
		'return (typeof process !== "undefined" && process.getBuiltinModule ? process.getBuiltinModule("node:sqlite") : require("node:sqlite"))',
	) as () => {
		DatabaseSync: new (path: string) => NodeSqliteDatabase;
	};
	const { DatabaseSync } = loadNodeSqlite();
	const raw = new DatabaseSync(":memory:");
	const sqlite = {
		close: () => raw.close(),
		prepare: (sql: string) => {
			const stmt = raw.prepare(sql);
			return {
				reader: true,
				all: (params: ReadonlyArray<unknown> = []) => stmt.all(...params),
				iterate: (params: ReadonlyArray<unknown> = []) => stmt.iterate(...params),
				run: (params: ReadonlyArray<unknown> = []) => {
					const result = stmt.run(...params);
					return {
						changes: Number(result.changes),
						lastInsertRowid: result.lastInsertRowid,
					};
				},
			};
		},
	};
	return {
		dialect: new SqliteDialect({ database: sqlite }),
		type: "sqlite",
	} as unknown as D1Database;
}

export function createAuth(authEnv: AuthEnv, requestUrl?: string) {
	const origin = requestUrl
		? new URL(requestUrl).origin
		: (authEnv.BETTER_AUTH_URL ?? "http://localhost:5173");
	const resource = `${origin}/mcp`;

	const instance = betterAuth({
		appName: "Stockroom Notes MCP",
		baseURL: origin,
		secret:
			authEnv.BETTER_AUTH_SECRET ??
			process.env.BETTER_AUTH_SECRET ??
			"dev-only-placeholder-secret-change-me-32chars",
		database: resolveDatabase(authEnv),
		emailAndPassword: {
			enabled: true,
		},
		ipAddressHeaders: ["cf-connecting-ip"],
		disabledPaths: ["/token"],
		databaseHooks: {
			user: {
				create: {
					after: async (user) => {
						// Create a personal company on the user's first sign-in with role "admin"
						if (!authEnv.DB) {
							return;
						}
						const orgId = crypto.randomUUID();
						const memberId = crypto.randomUUID();
						const now = Date.now();
						const baseName = user.name?.trim() || user.email.split("@")[0] || "Personal";
						const slug = `${baseName
							.toLowerCase()
							.replaceAll(/[^a-z0-9]+/g, "-")
							.replaceAll(/^-|-$/g, "")}-${orgId.slice(0, 6)}`;

						await authEnv.DB.batch([
							authEnv.DB.prepare(
								"INSERT INTO organization (id, name, slug, createdAt) VALUES (?, ?, ?, ?)",
							).bind(orgId, `${baseName}'s Company`, slug, now),
							authEnv.DB.prepare(
								"INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?, ?, ?, ?, ?)",
							).bind(memberId, orgId, user.id, "admin", now),
						]);
					},
				},
			},
		},
		plugins: [
			organization(),
			jwt({
				disableSettingJwtHeader: true,
			}),
			mcp({
				loginPage: "/sign-in",
				consentPage: "/consent",
				resource,
				scopes: ["openid", "profile", "email", "offline_access", "mcp:tools"],
			}),
			cimd({
				fetchClientMetadataResource: workersFetchClientMetadata,
				metadataProfile: "mcp-2026-07-28",
			}),
		],
	});

	return instance;
}

// Default export used by Better Auth CLI (`npx auth generate`)
// Default export used only by Better Auth CLI (`npx auth generate`) in Node.js
// <reference types="vite/client" />

export const auth =
	typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers"
		? (undefined as unknown as ReturnType<typeof createAuth>)
		: createAuth({});
