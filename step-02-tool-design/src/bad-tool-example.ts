import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

// DELIBERATELY BAD DESIGN — a teaching counter-example for step 2.
//
// This file is never imported by src/mcp-server.ts and never registered on the
// live server; it exists only so TOOL-DESIGN-COMPARISON.md can point at real
// code. Every choice below is wrong on purpose:
//
//   - "notes_op" is a vague name: clients that search tool names for the
//     user's words ("show my notes", "delete that note") never match it.
//   - The description is two words, so the model cannot tell what the tool
//     does, what it returns, or when to prefer another tool.
//   - One mega-tool mixes reading, writing and deleting behind a free-text
//     `op` parameter, with no enum and no length bounds, so bad calls are
//     only rejected by crashing deep inside the handler.
//   - No outputSchema and no structuredContent: the model gets prose to parse.
//   - No annotations: hosts cannot auto-approve reads and cannot confirm the
//     destructive path before it runs.
//   - Errors are opaque codes ("ERR_404") with no hint about what to try next.

export function registerBadNotesOp(server: McpServer): void {
	server.registerTool(
		"notes_op",
		{
			description: "Handles notes.",
			inputSchema: z.object({
				op: z
					.string()
					.optional()
					.describe("What to do, like list or get or make or remove."),
				id: z.string().optional(),
				account: z.string().optional(),
				stuff: z.string().optional(),
			}),
		},
		async () => {
			// No enum, no bounds, no pagination: this shape would dump every
			// note in full on every listing call, flooding the model's context.
			return {
				content: [{ type: "text", text: "ERR_404" }],
			};
		},
	);
}
