import { McpServer } from "@modelcontextprotocol/server";
import { registerCreateNote } from "./tools/create-note.ts";
import { registerDeleteNote } from "./tools/delete-note.ts";
import { registerGetNote } from "./tools/get-note.ts";
import { registerListCompanyMembers } from "./tools/list-company-members.ts";
import { registerListNotes } from "./tools/list-notes.ts";
import { registerNoteResource } from "./resources/note-resource.ts";
import { registerSummarizeNotesPrompt } from "./prompts/summarize-notes.ts";

export function createServer(): McpServer {
	const server = new McpServer(
		{
			name: "learn-mcp-step-04",
			version: "1.0.0",
		},
		{
			capabilities: {
				tools: {},
				resources: { listChanged: true },
				prompts: {},
			},
		},
	);

	registerListNotes(server);
	registerGetNote(server);
	registerCreateNote(server);
	registerDeleteNote(server);
	registerListCompanyMembers(server);
	registerNoteResource(server);
	registerSummarizeNotesPrompt(server);

	return server;
}
