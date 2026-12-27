import { env, exports } from "cloudflare:workers";
import { afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import { workersFetchClientMetadata } from "../src/auth.ts";

type RpcEnvelope = {
	jsonrpc: "2.0";
	id: number;
	result?: {
		isError?: boolean;
		content?: Array<{ type: string; text: string }>;
		structuredContent?: Record<string, unknown>;
		resources?: Array<{ uri: string; mimeType?: string }>;
		resourceTemplates?: Array<{ uriTemplate: string }>;
		contents?: Array<{ mimeType?: string; text: string }>;
		prompts?: Array<{ name: string }>;
		messages?: Array<{ role: string; content: { text: string } }>;
	};
	error?: { code?: number; message?: string };
};

function base64Url(bytes: Uint8Array): string {
	let binary = "";
	for (const b of bytes) binary += String.fromCharCode(b);
	return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function generatePkce(): Promise<{ verifier: string; challenge: string }> {
	const raw = crypto.getRandomValues(new Uint8Array(32));
	const verifier = base64Url(raw);
	const digest = await crypto.subtle.digest(
		"SHA-256",
		new TextEncoder().encode(verifier),
	);
	const challenge = base64Url(new Uint8Array(digest));
	return { verifier, challenge };
}

class CookieJar {
	private cookies = new Map<string, string>();

	update(response: Response): void {
		const setCookies =
			typeof response.headers.getSetCookie === "function"
				? response.headers.getSetCookie()
				: [];
		for (const header of setCookies) {
			const first = header.split(";")[0]?.trim();
			if (!first) continue;
			const eq = first.indexOf("=");
			if (eq > 0) {
				this.cookies.set(first.slice(0, eq), first.slice(eq + 1));
			}
		}
	}

	header(): string {
		return [...this.cookies.entries()]
			.map(([k, v]) => `${k}=${v}`)
			.join("; ");
	}
}

async function workerFetch(
	url: string,
	init: RequestInit = {},
	jar?: CookieJar,
): Promise<Response> {
	const headers = new Headers(init.headers);
	headers.set("host", "localhost");
	if (!headers.has("origin")) {
		headers.set("origin", new URL(url).origin);
	}
	if (jar) {
		const cookieHeader = jar.header();
		if (cookieHeader) {
			headers.set("cookie", cookieHeader);
		}
	}
	const res = await exports.default.fetch(
		new Request(url, {
			...init,
			headers,
			redirect: "manual",
		}),
	);
	jar?.update(res);
	return res;
}

async function provisionUserAndToken(params: {
	name: string;
	email: string;
	password: string;
}): Promise<{ accessToken: string; userId: string }> {
	const clientId = new URL(
		"/oauth/client.json",
		"https://example.test",
	).toString();
	const redirectUri = new URL(
		"/oauth/callback",
		"https://example.test",
	).toString();

	const originalFetch = globalThis.fetch;
	vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
		const reqUrl =
			typeof input === "string"
				? input
				: input instanceof URL
					? input.toString()
					: input.url;
		if (reqUrl === clientId) {
			return Response.json({
				client_id: clientId,
				client_name: "Test MCP Client",
				redirect_uris: [redirectUri],
				grant_types: ["authorization_code", "refresh_token"],
				response_types: ["code"],
				token_endpoint_auth_method: "none",
			});
		}
		return originalFetch(input, init);
	});

	const jar = new CookieJar();

	const signUpRes = await workerFetch(
		"http://localhost/api/auth/sign-up/email",
		{
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({
				name: params.name,
				email: params.email,
				password: params.password,
			}),
		},
		jar,
	);
	expect(signUpRes.status).toBe(200);
	const signUpJson = (await signUpRes.json()) as {
		user?: { id: string };
	};
	const userId = signUpJson.user?.id ?? "";
	expect(userId.length).toBeGreaterThan(0);

	const { verifier, challenge } = await generatePkce();
	const state = crypto.randomUUID();
	const authorizeUrl = new URL("http://localhost/api/auth/oauth2/authorize");
	authorizeUrl.searchParams.set("response_type", "code");
	authorizeUrl.searchParams.set("client_id", clientId);
	authorizeUrl.searchParams.set("redirect_uri", redirectUri);
	authorizeUrl.searchParams.set(
		"scope",
		"openid profile email offline_access mcp:tools",
	);
	authorizeUrl.searchParams.set("state", state);
	authorizeUrl.searchParams.set("code_challenge", challenge);
	authorizeUrl.searchParams.set("code_challenge_method", "S256");
	authorizeUrl.searchParams.set("resource", "http://localhost/mcp");

	const authRes = await workerFetch(authorizeUrl.toString(), {}, jar);
	expect([302, 303]).toContain(authRes.status);
	const location = authRes.headers.get("location") ?? "";

	let callbackUrl: URL;
	if (location.startsWith(redirectUri)) {
		callbackUrl = new URL(location);
	} else {
				const consentPageUrl = new URL(location, "http://localhost");
		const consentRes = await workerFetch(
			"http://localhost/api/auth/oauth2/consent",
			{
				method: "POST",
				headers: {
					"content-type": "application/json",
					referer: consentPageUrl.toString(),
				},
				body: JSON.stringify({
					accept: true,
					oauth_query: consentPageUrl.search.slice(1),
				}),
			},
			jar,
		);

		if (consentRes.status !== 200) {
			throw new Error(
				`Consent failed (${consentRes.status}): ${await consentRes.text()}`,
			);
		}

		expect(consentRes.status).toBe(200);
		const consentJson = (await consentRes.json()) as { url?: string };
		expect(consentJson.url).toBeDefined();
		callbackUrl = new URL(consentJson.url!);
	}

	expect(callbackUrl.searchParams.get("state")).toBe(state);
	const code = callbackUrl.searchParams.get("code");
	expect(code).toBeTruthy();

	const tokenBody = new URLSearchParams({
		grant_type: "authorization_code",
		client_id: clientId,
		code: code!,
		redirect_uri: redirectUri,
		code_verifier: verifier,
		resource: "http://localhost/mcp",
	});
	const tokenRes = await workerFetch("http://localhost/api/auth/oauth2/token", {
		method: "POST",
		headers: { "content-type": "application/x-www-form-urlencoded" },
		body: tokenBody.toString(),
	});
	expect(tokenRes.status).toBe(200);
	const tokenJson = (await tokenRes.json()) as {
		access_token?: string;
		token_type?: string;
	};
	expect(tokenJson.access_token).toBeTruthy();

	return {
		accessToken: tokenJson.access_token!,
		userId,
	};
}

async function rpcAs(
	accessToken: string,
	method: string,
	params?: unknown,
	id = 1,
): Promise<RpcEnvelope> {
	const res = await workerFetch("http://localhost/mcp", {
		method: "POST",
		headers: {
			authorization: `Bearer ${accessToken}`,
			"content-type": "application/json",
			accept: "application/json, text/event-stream",
		},
		body: JSON.stringify({
			jsonrpc: "2.0",
			id,
			method,
			...(params ? { params } : {}),
		}),
	});
	expect(res.status).toBe(200);
	const text = await res.text();
	const dataLine = text
		.split("\n")
		.filter((line) => line.startsWith("data: "))
		.at(-1);
	return JSON.parse(
		dataLine ? dataLine.slice("data: ".length) : text,
	) as RpcEnvelope;
}

function callToolAs(
	accessToken: string,
	name: string,
	args: Record<string, unknown>,
	id: number,
): Promise<RpcEnvelope> {
	return rpcAs(accessToken, "tools/call", { name, arguments: args }, id);
}

const SCHEMA_STATEMENTS = [
	'create table if not exists "user" ("id" text not null primary key, "name" text not null, "email" text not null unique, "emailVerified" integer not null, "image" text, "createdAt" date not null, "updatedAt" date not null)',
	'create table if not exists "session" ("id" text not null primary key, "expiresAt" date not null, "token" text not null unique, "createdAt" date not null, "updatedAt" date not null, "ipAddress" text, "userAgent" text, "userId" text not null, "activeOrganizationId" text)',
	'create table if not exists "account" ("id" text not null primary key, "accountId" text not null, "providerId" text not null, "userId" text not null, "accessToken" text, "refreshToken" text, "idToken" text, "accessTokenExpiresAt" date, "refreshTokenExpiresAt" date, "scope" text, "password" text, "createdAt" date not null, "updatedAt" date not null)',
	'create table if not exists "verification" ("id" text not null primary key, "identifier" text not null, "value" text not null, "expiresAt" date not null, "createdAt" date not null, "updatedAt" date not null)',
	'create table if not exists "organization" ("id" text not null primary key, "name" text not null, "slug" text not null unique, "logo" text, "createdAt" date not null, "metadata" text)',
	'create table if not exists "member" ("id" text not null primary key, "organizationId" text not null, "userId" text not null, "role" text not null, "createdAt" date not null)',
	'create table if not exists "invitation" ("id" text not null primary key, "organizationId" text not null, "email" text not null, "role" text, "status" text not null, "expiresAt" date not null, "createdAt" date not null, "inviterId" text not null)',
	'create table if not exists "jwks" ("id" text not null primary key, "publicKey" text not null, "privateKey" text not null, "createdAt" date not null, "expiresAt" date, "alg" text, "crv" text)',
	'create table if not exists "oauthClient" ("id" text not null primary key, "clientId" text not null unique, "clientSecret" text, "clientDiscoveryId" text, "disabled" integer, "skipConsent" integer, "enableEndSession" integer, "subjectType" text, "scopes" text, "clientCredentialsScopes" text, "userId" text, "createdAt" date, "updatedAt" date, "name" text, "uri" text, "icon" text, "contacts" text, "tos" text, "policy" text, "softwareId" text, "softwareVersion" text, "softwareStatement" text, "redirectUris" text not null, "postLogoutRedirectUris" text, "backchannelLogoutUri" text, "backchannelLogoutSessionRequired" integer, "tokenEndpointAuthMethod" text, "applicationType" text, "jwks" text, "jwksUri" text, "grantTypes" text, "responseTypes" text, "requirePKCE" integer, "dpopBoundAccessTokens" integer, "referenceId" text, "metadata" text)',
	'create table if not exists "oauthResource" ("id" text not null primary key, "identifier" text not null unique, "name" text not null, "accessTokenTtl" integer, "refreshTokenTtl" integer, "signingAlgorithm" text, "signingKeyId" text, "allowedScopes" text, "customClaims" text, "dpopBoundAccessTokensRequired" integer, "disabled" integer, "createdAt" date, "updatedAt" date, "policyVersion" integer, "metadata" text)',
	'create table if not exists "oauthClientResource" ("id" text not null primary key, "clientId" text not null, "resourceId" text not null, "metadata" text, "createdAt" date)',
	'create table if not exists "oauthRefreshToken" ("id" text not null primary key, "token" text not null unique, "clientId" text not null, "sessionId" text, "userId" text not null, "referenceId" text, "authorizationCodeId" text, "resources" text, "requestedUserInfoClaims" text, "expiresAt" date not null, "createdAt" date not null, "revoked" date, "rotatedAt" date, "rotationReplayResponse" text, "rotationReplayExpiresAt" date, "authTime" date, "confirmation" text, "scopes" text not null)',
	'create table if not exists "oauthAccessToken" ("id" text not null primary key, "token" text not null unique, "clientId" text not null, "sessionId" text, "userId" text, "referenceId" text, "authorizationCodeId" text, "resources" text, "requestedUserInfoClaims" text, "refreshId" text, "expiresAt" date not null, "createdAt" date not null, "revoked" date, "confirmation" text, "scopes" text not null)',
	'create table if not exists "oauthConsent" ("id" text not null primary key, "clientId" text not null, "userId" text, "referenceId" text, "resources" text, "requestedUserInfoClaims" text, "scopes" text not null, "createdAt" date not null, "updatedAt" date not null)',
	'create table if not exists "oauthClientAssertion" ("id" text not null primary key, "expiresAt" date not null)',
];


	beforeAll(async () => {
	for (const sql of SCHEMA_STATEMENTS) {
		await env.DB.prepare(sql).run();
	}
});

afterEach(() => {
	vi.restoreAllMocks();
});


	describe("OAuth discovery, challenge, isolation, RBAC, and CIMD security", () => {
	it("serves RFC 9728 / RFC 8414 metadata and rejects unauthenticated /mcp with 401 WWW-Authenticate", async () => {
		const prmRes = await workerFetch(
			"http://localhost/.well-known/oauth-protected-resource",
		);
		expect(prmRes.status).toBe(200);
		const prm = (await prmRes.json()) as {
			resource?: string;
			authorization_servers?: string[];
		};
		expect(prm.resource).toBe("http://localhost/mcp");
		expect(prm.authorization_servers).toEqual(
			expect.arrayContaining(["http://localhost/api/auth"]),
		);

		const asRes = await workerFetch(
			"http://localhost/.well-known/oauth-authorization-server/api/auth",
		);
		expect(asRes.status).toBe(200);
		const asMeta = (await asRes.json()) as {
			issuer?: string;
			client_id_metadata_document_supported?: boolean;
		};
		expect(asMeta.issuer).toBe("http://localhost/api/auth");
		expect(asMeta.client_id_metadata_document_supported).toBe(true);

		const unauthRes = await workerFetch("http://localhost/mcp", {
			method: "POST",
			headers: {
				"content-type": "application/json",
				accept: "application/json, text/event-stream",
			},
			body: JSON.stringify({
				jsonrpc: "2.0",
				id: 1,
				method: "tools/list",
			}),
		});
		expect(unauthRes.status).toBe(401);
		const wwwAuth = unauthRes.headers.get("www-authenticate") ?? "";
		expect(wwwAuth).toContain("Bearer");
		expect(wwwAuth).toContain("resource_metadata=");
	});

	it("isolates notes, resources, and prompts across different authenticated users", async () => {
		const suffix = Date.now().toString(36);
		const alice = await provisionUserAndToken({
			name: "Alice Admin",
			email: `alice-${suffix}@alpha.test`,
			password: "Password123!",
		});
		const bob = await provisionUserAndToken({
			name: "Bob Owner",
			email: `bob-${suffix}@beta.test`,
			password: "Password123!",
		});

		const createAlice = await callToolAs(
			alice.accessToken,
			"create_note",
			{
				account: "Alpha Foods",
				category: "pricing",
				content: "Alice confidential Q1 pricing tier.",
			},
			10,
		);
		expect(createAlice.result?.isError).not.toBe(true);
		const aliceNoteId = String(createAlice.result?.structuredContent?.id);
		expect(aliceNoteId).toBeTruthy();

		const listAlice = await callToolAs(alice.accessToken, "list_notes", {}, 11);
		expect(listAlice.result?.structuredContent?.total).toBe(1);

		const readAliceRes = await rpcAs(
			alice.accessToken,
			"resources/read",
			{ uri: `note://${aliceNoteId}` },
			12,
		);
		expect(readAliceRes.error).toBeUndefined();
		expect(readAliceRes.result?.contents?.[0]?.text).toContain(
			"Alice confidential Q1 pricing tier.",
		);

		const listBob = await callToolAs(bob.accessToken, "list_notes", {}, 20);
		expect(listBob.result?.structuredContent?.total).toBe(0);

		const getBob = await callToolAs(
			bob.accessToken,
			"get_note",
			{ id: aliceNoteId },
			21,
		);
		expect(getBob.result?.isError).toBe(true);

		const delBob = await callToolAs(
			bob.accessToken,
			"delete_note",
			{ id: aliceNoteId },
			22,
		);
		expect(delBob.result?.isError).toBe(true);

		const readBobRes = await rpcAs(
			bob.accessToken,
			"resources/read",
			{ uri: `note://${aliceNoteId}` },
			23,
		);
		expect(readBobRes.error).toBeDefined();

		const promptBob = await rpcAs(
			bob.accessToken,
			"prompts/get",
			{ name: "summarize_notes", arguments: {} },
			24,
		);
		expect(promptBob.result?.messages?.[0]?.content.text).toContain(
			"No saved notes matched",
		);
	});

	it("enforces admin vs. member role on list_company_members", async () => {
		const suffix = Date.now().toString(36);
		const adminUser = await provisionUserAndToken({
			name: "Company Admin",
			email: `admin-${suffix}@acme.test`,
			password: "Password123!",
		});

		const adminMember = await env.DB.prepare(
			"SELECT organizationId FROM member WHERE userId = ?",
		)
			.bind(adminUser.userId)
			.first<{ organizationId: string }>();
		expect(adminMember?.organizationId).toBeTruthy();

		const teammate = await provisionUserAndToken({
			name: "Regular Member",
			email: `member-${suffix}@acme.test`,
			password: "Password123!",
		});
		await env.DB.prepare("DELETE FROM member WHERE userId = ?")
			.bind(teammate.userId)
			.run();
		await env.DB.prepare(
			"INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?, ?, ?, ?, ?)",
		)
			.bind(
				crypto.randomUUID(),
				adminMember!.organizationId,
				teammate.userId,
				"member",
				Date.now(),
			)
			.run();

		const adminCall = await callToolAs(
			adminUser.accessToken,
			"list_company_members",
			{},
			30,
		);
		expect(adminCall.result?.isError).not.toBe(true);
		expect(adminCall.result?.structuredContent?.total).toBe(2);

		const memberCall = await callToolAs(
			teammate.accessToken,
			"list_company_members",
			{},
			31,
		);
		expect(memberCall.result?.isError).toBe(true);
		expect(memberCall.result?.content?.[0]?.text).toContain("Access denied");
	});

	it("refuses HTTP redirects (301/302/303/307/308), blocks unsafe hosts, and passes 304 Not Modified in CIMD fetcher", async () => {
		const metaUrl = new URL("/meta.json", "https://example.test").toString();
		const httpMetaUrl = new URL("/meta.json", "http://example.test").toString();

		await expect(workersFetchClientMetadata(httpMetaUrl)).rejects.toThrow(
			/https/i,
		);
		await expect(
			workersFetchClientMetadata("https://localhost/meta.json"),
		).rejects.toThrow(/not allowed/i);
		await expect(
			workersFetchClientMetadata(
				new URL("/meta.json", "https://127.0.0.1").toString(),
			),
		).rejects.toThrow(/not allowed/i);
		await expect(
			workersFetchClientMetadata(
				new URL("/meta.json", "https://169.254.169.254").toString(),
			),
		).rejects.toThrow(/not allowed/i);
		await expect(
			workersFetchClientMetadata(
				new URL("/meta.json", "https://10.0.0.1").toString(),
			),
		).rejects.toThrow(/not allowed/i);

		const redirectStatuses = new Array<number>(301, 302, 303, 307, 308);
		for (const status of redirectStatuses) {
			vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
				new Response(null, {
					status,
					headers: { location: metaUrl },
				}),
			);
			await expect(workersFetchClientMetadata(metaUrl)).rejects.toThrow(
				new RegExp(`redirect \\(${status}\\)`),
			);
		}

		vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
			new Response(null, {
				status: 304,
				headers: { etag: '"v1"' },
			}),
		);
		const notModifiedRes = await workersFetchClientMetadata(metaUrl, {
			headers: { "If-None-Match": '"v1"' },
		});
		expect(notModifiedRes.status).toBe(304);
		expect(notModifiedRes.headers.get("etag")).toBe('"v1"');
	});
})
