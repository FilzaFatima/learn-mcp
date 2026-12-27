# Step 04 — OAuth 2.1 + CIMD Authentication, Tenant Isolation & Role-Based Authorization

## Live Deployment
- **MCP Endpoint:** `https://workers.dev`
- **Protected Resource Metadata (RFC 9728):** `https://workers.dev`
- **Authorization Server Metadata (RFC 8414):** `https://workers.dev`
- **JWKS Endpoint:** `https://workers.dev`

## Architecture Overview

### 1. OAuth 2.1 + Client ID Metadata Documents (CIMD) on Cloudflare Workers
- **Authorization & Resource Server (`src/auth.ts`, `src/index.ts`):** Uses `better-auth` with the `jwt()`, `organization()`, `@better-auth/mcp` (`mcp()`), and `@better-auth/cimd` (`cimd()`) plugins backed by Cloudflare D1 (`env.DB`).
- **Discovery & `401` Challenge Flow:**
  - Unauthenticated requests to `/mcp` are rejected by `requireMcpAuth(...)` with `401 Unauthorized` and a `WWW-Authenticate: Bearer resource_metadata=".../.well-known/oauth-protected-resource/mcp", scope="mcp:tools"` header.
  - Clients discover the authorization server via `/.well-known/oauth-protected-resource` and `/.well-known/oauth-authorization-server/api/auth`, which advertises `"client_id_metadata_document_supported": true` and `"code_challenge_methods_supported": ["S256"]`.
  - Browser users complete sign-in / sign-up at `/sign-in` and approve scopes at `/consent` (`src/ui/pages.ts`), exchanging a PKCE authorization code for an EdDSA (`Ed25519`) JWT access token audience-bound to `https://workers.dev`.

### 2. SSRF & Redirect Hardening for CIMD Fetcher (`workersFetchClientMetadata`)
- Because CIMD treats a client's HTTPS URL as its `client_id`, the authorization server fetches untrusted client metadata URLs during authorization.
- `workersFetchClientMetadata` in `src/auth.ts` enforces:
  1. **HTTPS-only** scheme with no embedded URL credentials.
  2. **Host allowlisting**: blocks `localhost`, `.localhost`, `.local`, `.internal`, and IPv4/IPv6 loopback, link-local (`169.254.0.0/16` metadata IP), RFC 1918 private ranges, CGNAT, and reserved addresses.
  3. **No redirect following (`redirect: "manual"`)**: explicitly throws on `301`, `302`, `303`, `307`, and `308` responses to prevent open-redirect SSRF bypasses, while passing `304 Not Modified` through for `If-None-Match` ETag revalidation.
  4. **Size & timeout caps**: 8-second `AbortSignal.timeout(8000)` and 64 KiB body cap.

### 3. Company & User Isolation (`src/notes/store.ts`, `src/auth-context.ts`)
- On every authenticated `/mcp` request, `src/index.ts` verifies the JWT signature, issuer, audience (`${origin}/mcp`), expiry, and `mcp:tools` scope, then queries D1 (`user` joined with `member`) to resolve the caller's live `organizationId` and `role`.
- That verified `CallerContext` is injected into the stateless per-request `McpServer` via `createMcpHandler(createServer, { authContext: { props: caller } })`.
- All Workers KV (`env.NOTES`) keys are partitioned by both company and user:
  - Note records: `org:<organizationId>:user:<userId>:note:<noteId>`
  - Account indexes: `org:<organizationId>:user:<userId>:account:<account>`
- Tools (`list_notes`, `get_note`, `create_note`, `delete_note`), resources (`note://{id}`), and prompts (`summarize_notes`) read `requireCallerContext()`, ensuring users in different companies—or different users within the same company—cannot enumerate, read, or delete each other's notes.

### 4. Role-Based Access Control (`list_company_members`)
- `databaseHooks.user.create.after` in `src/auth.ts` automatically creates a personal company (`organization`) and assigns the first user the `"admin"` role in `member`.
- `list_company_members` (`src/tools/list-company-members.ts`) checks `caller.role === "admin"` against the live D1 `member` row on every invocation:
  - `"admin"` callers receive all members and roles in their `organizationId`.
  - Non-admin `"member"` callers receive a structured MCP tool error (`isError: true`) explaining that admin privileges are required.

## Verification Summary
- **Automated Vitest Suite (`npm test`):**
  1. Verifies RFC 9728 / RFC 8414 discovery endpoints and `401` `WWW-Authenticate` challenge on unauthenticated `/mcp`.
  2. Provisions two separate users via full OAuth 2.1 + PKCE + CIMD flows and proves cross-user isolation across `create_note`, `list_notes`, `get_note`, `delete_note`, `note://{id}`, and `summarize_notes`.
  3. Verifies `"admin"` succeeds on `list_company_members` while a `"member"` in the same company receives `isError: true` access denied.
  4. Verifies `workersFetchClientMetadata` blocks `http://`, `localhost`, `127.0.0.1`, `169.254.169.254`, `10.0.0.1`, refuses `301`/`302`/`303`/`307`/`308` redirects, and passes `304 Not Modified`.
- **Live Clients:** Tested end-to-end against `https://workers.dev` in Claude (`claude.png`) and ChatGPT (`chatgpt.png`).
