import { McpServer } from "@modelcontextprotocol/server";
import { registerCreateNote } from "./tools/create-note.ts";
import { registerDeleteNote } from "./tools/delete-note.ts";
import { registerGetNote } from "./tools/get-note.ts";
import { registerListNotes } from "./tools/list-notes.ts";

export function createServer(): McpServer {
	// One fresh server per request: createMcpHandler calls this factory for every
	// request, so nothing about one request can survive into another. Under the
	// 2026-07-28 spec there are no protocol sessions to hold that state either.
	const server = new McpServer({
		name: "learn-mcp-step-02",
		version: "0.1.0",
	});

	registerListNotes(server);
	registerGetNote(server);
	registerCreateNote(server);
	registerDeleteNote(server);

	return server;
}
