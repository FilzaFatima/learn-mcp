import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

const inputSchema = z.object({
	timezone: z
		.string()
		.min(1)
		.max(64)
		.optional()
		.describe(
			"An IANA time zone name, such as 'UTC', 'Asia/Karachi' or 'America/New_York'. Omit it for UTC.",
		),
});

const outputSchema = z.object({
	timezone: z.string().describe("The time zone the time was rendered in."),
	localTime: z
		.string()
		.describe("The current time in that zone, in a human-readable form."),
	isoTime: z
		.string()
		.describe("The same moment in UTC, in ISO 8601 format."),
});

export function registerGetTime(server: McpServer): void {
	server.registerTool(
		"get_time",
		{
			title: "Get time",
			description:
				"Return the current date and time, optionally in a given IANA time zone, defaulting to UTC. Use it when the user asks what time it is somewhere. For greetings by name, use greet instead.",
			inputSchema,
			outputSchema,
			annotations: {
				readOnlyHint: true,
				destructiveHint: false,
				idempotentHint: false,
				openWorldHint: false,
			},
		},
		async ({ timezone }) => {
			const zone = timezone ?? "UTC";
			let localTime: string;
			try {
				localTime = new Intl.DateTimeFormat("en-GB", {
					timeZone: zone,
					dateStyle: "full",
					timeStyle: "long",
				}).format(new Date());
			} catch {
				// Recoverable tool error: name the bad input and how to fix it,
				// so the model can retry with a valid zone instead of crashing.
				return {
					isError: true,
					content: [
						{
							type: "text",
							text: `Unknown timezone '${zone}'. Give an IANA time zone name such as 'UTC', 'Asia/Karachi' or 'America/New_York', or omit it for UTC.`,
						},
					],
				};
			}
			return {
				content: [
					{
						type: "text",
						text: `In ${zone}, it is ${localTime} (UTC: ${new Date().toISOString()}).`,
					},
				],
				structuredContent: {
					timezone: zone,
					localTime,
					isoTime: new Date().toISOString(),
				},
			};
		},
	);
}
