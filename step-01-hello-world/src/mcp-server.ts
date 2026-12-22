import { McpServer } from "@modelcontextprotocol/server";
import { registerGetTime } from "./tools/get-time.ts";
import { registerGreet } from "./tools/greet.ts";

export function createServer(): McpServer {
	// One fresh server per request: createMcpHandler calls this factory for every
	// request, so nothing about one request can survive into another. Under the
	// 2026-07-28 spec there are no protocol sessions to hold that state either.
	const server = new McpServer({
		name: "learn-mcp-step-01",
		version: "0.1.0",
	});

	registerGreet(server);
	registerGetTime(server);

	return server;
}
