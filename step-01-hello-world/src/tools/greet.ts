import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

const inputSchema = z.object({
	name: z
		.string()
		.min(1)
		.max(100)
		.describe("The name to greet, for example a customer's first name."),
});

const outputSchema = z.object({
	greeting: z
		.string()
		.describe("The friendly greeting returned for the given name."),
});

export function registerGreet(server: McpServer): void {
	server.registerTool(
		"greet",
		{
			title: "Greet",
			description:
				"Return a short, friendly greeting for one person by name. Use it when the user asks to be greeted or wants a hello message. For the current time in a region, use get_time instead.",
			inputSchema,
			outputSchema,
			annotations: {
				readOnlyHint: true,
				destructiveHint: false,
				idempotentHint: true,
				openWorldHint: false,
			},
		},
		async ({ name }) => {
			const greeting = `Hello, ${name}! Welcome to Stockroom's sales assistant.`;
			return {
				content: [{ type: "text", text: greeting }],
				structuredContent: { greeting },
			};
		},
	);
}
