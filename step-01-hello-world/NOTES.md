# Step 01 notes: Hello World: A Minimal Remote MCP Server on Cloudflare

Live server: https://learn-mcp-step-01.fatimafilza199.workers.dev/mcp
Route:  FDE Hackathon  
Hours:  at home in 4 hours 
Defence video: not required until step 4

## What I built and how to run it

A minimal remote MCP server on Cloudflare Workers, written in TypeScript, with no auth yet. The Worker `learn-mcp-step-01` serves MCP over Streamable HTTP at `/mcp` using Cloudflare's stateless `createMcpHandler` from `agents/mcp/server` with MCP SDK v2 (`@modelcontextprotocol/server@2.4.0`, the exact version `agents@0.37.1` lists as its peer dependency). The handler is created once at module level; for every request it calls a `createServer()` factory that builds a fresh `McpServer` and registers two tools: `greet` (required `name`, 1–100 characters) and `get_time` (optional IANA `timezone`, defaulting to UTC, with a recoverable `isError` result for an unknown zone). Both tools use Zod 4 schemas wrapped in `z.object(...)`, carry `readOnlyHint: true` annotations, and return structured content beside a short text summary.

Run it from this folder: `npm install`, then `npm run dev` (local Worker at `http://localhost:5173/mcp`), `npm test` (Vitest suite running in the Workers runtime through Cloudflare's Vitest plugin), `npm run typecheck` (`cf workers types && tsc`), and `npm run deploy` (`cf deploy`). Deployed version: `a130bcf4-75e3-4556-a133-481b04011dd3`.

## My decisions

- One fresh `McpServer` per request, inside the factory. The SDK's own factory contract enforces this: its handler throws "The factory returned an instance that is still serving another request" for a reused instance, and a shared module-level server would let concurrent requests read each other's state inside one isolate. The suite's 20-concurrent-request test is the proof that each response holds only its own name.
- SDK discipline: `@modelcontextprotocol/server@2.4.0` pinned to `agents@0.37.1`'s peer table (read from `node_modules/agents/package.json` after install); `npm ls @modelcontextprotocol/sdk` is empty, so v1 never enters the tree. The Cloudflare doc page's `2.3.1` example was stale relative to the installed release.
- Tooling: scaffolded with `cf init` (cf 1.2.0) into a temporary subfolder, moved the generated files up and deleted the folder, because `cf init <name>` always creates a new directory and `cf init .` runs the different existing-project flow. The template's `WORLD` binding was dropped (step 1 has no bindings), `compatibilityDate` set to 2026-12-21 in UTC with no `nodejs_compat` flag, and the `typecheck` script normalized to `cf workers types && tsc` as the stack requires.
- Testing friction, fixed: every test first failed with HTTP 403 because the SDK's DNS-rebinding middleware rejects requests with no `Host` header, and a `Request` built directly against the Worker's fetch export carries none; the tests now send `host: "localhost"` explicitly, which the handler's default allowlist accepts. The concurrency test's names were zero-padded after `requester-10` falsely matched the substring `requester-1`.
- Deploy friction, fixed: `cf auth login` runs a device-code flow (the first code expired while signing into GitHub; a second one succeeded), and the OS keyring is unavailable to `cf`, so the OAuth token sits in a plaintext config file, which `cf` says it will retry in the keyring on the next login. The first deploy also stopped because the account had no `workers.dev` subdomain; registering `fatimafilza199` once in the dashboard unblocked it. `cf auth whoami` is now the first command before any deploy.
- `get_time` renders with `Intl.DateTimeFormat` inside a try/catch and returns a recoverable `isError` message naming the bad zone, rather than throwing through the transport; `greet` and `get_time` descriptions each say when to use the other tool, so the model can choose between them.

## Screenshots

`claude.png` and `chatgpt.png` sit in this folder, showing the model calling `greet` in Claude and in ChatGPT. (If you are reading this before committing, they are not saved yet.)

## Practice

Practice: Practice: 1 B, 2 D, 3 A, 4 C, 5 A, 6 C, 7 B, 8 D, 9 B, 10 C, 11 D, 12 C, 13 A, 14 A, 15 D


## Reflection

- What I learned:How to build and deploy a stateless Streamable HTTP MCP server on Cloudflare Workers that instantiates a fresh McpServer per request and returns structured tool outputs with read-only annotations.
- What was hard, and how I got past it:Getting past the initial 403 DNS rebinding check in the Workers test runtime (fixed by setting host: "localhost") and setting up my workers.dev subdomain during deployment.
- What I will learn next on my own:How to add persistent state and more complex domain tools in Step 02, and eventually secure remote MCP servers with OAuth.