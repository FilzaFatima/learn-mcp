import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
	NOTE_CATEGORIES,
	listNotes,
	notePreview,
} from "../notes/store.ts";

const inputSchema = z.object({
	account: z
		.string()
		.min(1)
		.max(100)
		.optional()
		.describe(
			"Show only notes for one account (a customer's name). Omit it to list notes for every account.",
		),
	category: z
		.enum(NOTE_CATEGORIES)
		.optional()
		.describe(
			"Show only notes of this kind. Omit it to list notes of every kind.",
		),
	limit: z
		.number()
		.int()
		.min(1)
		.max(20)
		.optional()
		.describe(
			"How many note previews to return in this page, between 1 and 20. Defaults to 10.",
		),
	cursor: z
		.string()
		.min(1)
		.max(64)
		.optional()
		.describe(
			"The nextCursor value from a previous list_notes call, to see the next page. Omit it for the first page.",
		),
});

const outputSchema = z.object({
	notes: z.array(
		z.object({
			id: z.string().describe("The note's ID; pass it to get_note."),
			account: z.string().describe("The account the note belongs to."),
			category: z
				.enum(NOTE_CATEGORIES)
				.describe("The note's kind."),
			preview: z
				.string()
				.describe("The first characters of the note's content."),
			createdAt: z.string().describe("When the note was created, ISO 8601."),
		}),
	),
	total: z
		.number()
		.int()
		.describe("How many notes match the filters in total, across all pages."),
	nextCursor: z
		.string()
		.optional()
		.describe(
			"Present when more pages follow; pass it back as cursor for the next page.",
		),
});

// The cursor is an opaque, tamper-resistant-as-possible page pointer: the
// offset is wrapped rather than exposed as a bare number, and a malformed
// cursor simply reads as page one.
function encodeCursor(offset: number): string {
	return btoa(`off:${offset}`);
}
function decodeCursor(cursor: string | undefined): number {
	if (!cursor) return 0;
	try {
		const match = /^off:(\d+)$/.exec(atob(cursor));
		return match ? Number.parseInt(match[1], 10) : 0;
	} catch {
		return 0;
	}
}

export function registerListNotes(server: McpServer): void {
	server.registerTool(
		"list_notes",
		{
			title: "List notes",
			description:
				"List saved account notes as short previews, newest first, with an optional account and category filter. Use it whenever the user wants to see or browse their notes; it never returns full note text, so call get_note with an id for the whole note. When the user wants to record a new note, use create_note instead.",
			inputSchema,
			outputSchema,
			annotations: {
				readOnlyHint: true,
				destructiveHint: false,
				openWorldHint: false,
			},
		},
				async ({ account, category, limit, cursor }) => {
			const records = await listNotes({ account, category });
			const pageSize = limit ?? 10;
			const offset = decodeCursor(cursor);
			const page = records.slice(offset, offset + pageSize);
			const previews = page.map(notePreview);
			const nextCursor =
				offset + pageSize < records.length
					? encodeCursor(offset + pageSize)
					: undefined;

			const header =
				previews.length === 0
					? "Showing 0 of 0 matching notes."
					: `Showing ${previews.length} of ${records.length} matching notes. Use get_note with an id for a full note:`;

			const lines = previews.map(
				(n) =>
					`- [${n.id}] ${n.account} (${n.category}, ${n.createdAt}): ${n.preview}`,
			);

			const cursorHint = nextCursor
				? `\nNext page cursor: ${nextCursor}`
				: "";

			const text =
				previews.length === 0
					? header
					: `${header}\n${lines.join("\n")}${cursorHint}`;

			return {
				content: [{ type: "text", text }],
				structuredContent: {
					notes: previews,
					total: records.length,
					...(nextCursor ? { nextCursor } : {}),
				},
			};
		},
	);
}
