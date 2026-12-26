import { createMcpHandler } from "agents/mcp/server";
import { createServer } from "./mcp-server.ts";

// The stateless handler holds no request data, so a single module-level
// instance can serve every request; each request gets a fresh McpServer
// from the factory in mcp-server.ts.
const handler = createMcpHandler(createServer);

export default {
	fetch: (request, env, ctx) => handler(request, env, ctx),
} satisfies ExportedHandler;
