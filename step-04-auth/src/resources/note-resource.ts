import { type McpServer, ResourceTemplate } from "@modelcontextprotocol/server";
import { requireCallerContext } from "../auth-context.ts";
import { getNote, listNotes } from "../notes/store.ts";

export function registerNoteResource(server: McpServer): void {
	const template = new ResourceTemplate("note://{id}", {
		list: async () => {
			const caller = requireCallerContext();
			const notes = await listNotes(caller, {});
			return {
				resources: notes.map((note) => ({
					uri: `note://${note.id}`,
					name: `${note.account} (${note.category})`,
					description: note.content.slice(0, 80),
					mimeType: "application/json",
				})),
			};
		},
		complete: {
			id: async (value: string): Promise<string[]> => {
				const caller = requireCallerContext();
				const notes = await listNotes(caller, {});
				return notes
					.map((note) => note.id)
					.filter((id) => id.startsWith(value));
			},
		},
	});

	server.registerResource(
		"note",
		template,
		{
			title: "Account note",
			description: "Read a single saved account note as JSON by its ID.",
			mimeType: "application/json",
		},
		async (uri, variables) => {
			const caller = requireCallerContext();
			const id = Array.isArray(variables.id) ? variables.id[0] : variables.id;
			if (!id) {
				throw new Error("Missing note ID in URI.");
			}
			const note = await getNote(caller, id);
			if (!note) {
				throw new Error(`Note not found: ${id}`);
			}
			return {
				contents: [
					{
						uri: uri.href,
						mimeType: "application/json",
						text: JSON.stringify(note, null, 2),
					},
				],
			};
		},
	);
}
