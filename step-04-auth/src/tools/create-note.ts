import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { requireCallerContext } from "../auth-context.ts";
import { NOTE_CATEGORIES, createNote, noteRecordSchema } from "../notes/store.ts";

const inputSchema = z.object({
	account: z
		.string()
		.min(1)
		.max(100)
		.describe(
			"The account the note belongs to, usually a customer's name, for example 'Karachi Foods'.",
		),
	content: z
		.string()
		.min(1)
		.max(1000)
		.describe(
			"The note's full text, up to 1000 characters, for example 'Called Ali at Karachi Foods, wants a price list on Friday'.",
		),
	category: z
		.enum(NOTE_CATEGORIES)
		.describe(
			"The note's kind: 'call', 'follow-up', 'pricing' or 'general'.",
		),
});

const outputSchema = noteRecordSchema;

export function registerCreateNote(server: McpServer): void {
	server.registerTool(
		"create_note",
		{
			title: "Create note",
			description:
				"Save a new note about an account in your workspace and return the saved note, including its ID. Use it whenever the user asks to record, add or jot down a note about a customer. To read notes back, use list_notes and get_note; to remove one, use delete_note.",
			inputSchema,
			outputSchema,
			annotations: {
				readOnlyHint: false,
				destructiveHint: false,
				idempotentHint: false,
				openWorldHint: false,
			},
		},
		async ({ account, content, category }) => {
			const caller = requireCallerContext();
			const record = await createNote(caller, { account, content, category });
			try {
				await server.sendResourceListChanged();
			} catch {
				// Ignore when called over a stateless POST without an open SSE stream
			}
			return {
				content: [
					{
						type: "text",
						text: `Saved the ${category} note for ${record.account}. Its ID is ${record.id}; pass that to get_note or delete_note.`,
					},
				],
				structuredContent: record,
			};
		},
	);
}
