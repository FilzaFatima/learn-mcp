import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { requireCallerContext } from "../auth-context.ts";
import { deleteNote } from "../notes/store.ts";

const inputSchema = z.object({
	id: z
		.string()
		.min(1)
		.max(64)
		.describe(
			"The ID of the note to delete, as given by list_notes, get_note or create_note.",
		),
});

const outputSchema = z.object({
	deleted: z.boolean().describe("True when the note was removed."),
	id: z.string().describe("The ID of the note that was deleted."),
	account: z
		.string()
		.describe("The account the deleted note belonged to."),
});

export function registerDeleteNote(server: McpServer): void {
	server.registerTool(
		"delete_note",
		{
			title: "Delete note",
			description:
				"Permanently delete one of your saved notes by its ID. Use it only when the user clearly asks to remove a note; it cannot be undone, and hosts confirm before it runs. Call list_notes first when you are not sure which ID the user means.",
			inputSchema,
			outputSchema,
			annotations: {
				readOnlyHint: false,
				destructiveHint: true,
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		async ({ id }) => {
			const caller = requireCallerContext();
			const record = await deleteNote(caller, id);
			if (!record) {
				return {
					isError: true,
					content: [
						{
							type: "text",
							text: `No note with id '${id}', so nothing was deleted. Call list_notes to see the IDs of the notes that exist.`,
						},
					],
				};
			}
			try {
				await server.sendResourceListChanged();
			} catch {
				// Ignore when called over a stateless POST without an open SSE stream
			}
			return {
				content: [
					{
						type: "text",
						text: `Deleted the note for ${record.account} with ID ${record.id}.`,
					},
				],
				structuredContent: {
					deleted: true,
					id: record.id,
					account: record.account,
				},
			};
		},
	);
}
