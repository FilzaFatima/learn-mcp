import { type McpServer, completable } from "@modelcontextprotocol/server";
import { z } from "zod";
import { requireCallerContext } from "../auth-context.ts";
import { NOTE_CATEGORIES, listNotes } from "../notes/store.ts";

export function registerSummarizeNotesPrompt(server: McpServer): void {
	server.registerPrompt(
		"summarize_notes",
		{
			title: "Summarize account notes",
			description:
				"Compile your saved account notes (optionally filtered by category or account) into a structured briefing with action items.",
			argsSchema: {
				category: completable(
					z
						.enum(NOTE_CATEGORIES)
						.optional()
						.describe(
							"Optional category filter: call, follow-up, pricing, or general.",
						),
					async (value) => {
						const prefix = (value ?? "").toLowerCase();
						return NOTE_CATEGORIES.filter((cat) => cat.startsWith(prefix));
					},
				),
				account: completable(
					z
						.string()
						.optional()
						.describe("Optional customer account name filter."),
					async (value): Promise<string[]> => {
						const caller = requireCallerContext();
						const prefix = (value ?? "").toLowerCase();
						const notes = await listNotes(caller, {});
						const accounts = [...new Set(notes.map((n) => n.account))];
						return accounts.filter((acc) =>
							acc.toLowerCase().startsWith(prefix),
						);
					},
				),
			},
		},
		async ({ category, account }) => {
			const caller = requireCallerContext();
			const notes = await listNotes(caller, {
				...(category ? { category } : {}),
				...(account ? { account } : {}),
			});

			const formatted =
				notes.length === 0
					? "No saved notes matched the selected filters."
					: notes
							.map(
								(n) =>
									`- [${n.id}] ${n.account} (${n.category}, ${n.updatedAt}): ${n.content}`,
							)
							.join("\n");

			return {
				description: "Briefing prompt for saved account notes",
				messages: [
					{
						role: "user",
						content: {
							type: "text",
							text: [
								"Summarize the following Stockroom account notes into:",
								"1. Key themes per account",
								"2. Urgent follow-ups or pricing requests",
								"3. Recommended next actions",
								"",
								"Notes:",
								formatted,
							].join("\n"),
						},
					},
				],
			};
		},
	);
}
