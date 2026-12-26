import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vite-plus/test";
import { createServer } from "../src/mcp-server.ts";

// A parsed JSON-RPC response envelope, narrowed to the fields these tests read.
type RpcEnvelope = {
	jsonrpc: "2.0";
	id: number;
	result?: {
		isError?: boolean;
		content?: Array<{ type: string; text: string }>;
		structuredContent?: Record<string, unknown>;
	};
	error?: { message?: string };
};

// Send one MCP request to the Worker through its own fetch export, so the
// tests run against the real handler in the Workers runtime. The handler may
// answer with plain JSON or an SSE-framed message; both are handled here.
async function rpc(
	method: string,
	params?: unknown,
	id = 1,
): Promise<RpcEnvelope> {
	const request = new Request("http://localhost/mcp", {
		method: "POST",
		headers: {
			// The handler's DNS-rebinding protection rejects requests with no
			// Host header. Real HTTP requests always carry one, but a Request
			// built directly against the Worker's fetch export does not, so the
			// tests supply it: "localhost" is in the handler's default allowlist.
			host: "localhost",
			"content-type": "application/json",
			accept: "application/json, text/event-stream",
		},
		body: JSON.stringify({
			jsonrpc: "2.0",
			id,
			method,
			...(params ? { params } : {}),
		}),
	});
	const response = await exports.default.fetch(request);
	expect(response.status).toBe(200);
	const text = await response.text();
	const dataLine = text
		.split("\n")
		.filter((line) => line.startsWith("data: "))
		.at(-1);
	return JSON.parse(
		dataLine ? dataLine.slice("data: ".length) : text,
	) as RpcEnvelope;
}

function callTool(
	name: string,
	args: Record<string, unknown>,
	id: number,
): Promise<RpcEnvelope> {
	return rpc("tools/call", { name, arguments: args }, id);
}

function textOf(envelope: RpcEnvelope): string {
	return envelope.result?.content?.map((part) => part.text).join("\n") ?? "";
}

function structured(envelope: RpcEnvelope): Record<string, unknown> {
	return envelope.result?.structuredContent ?? {};
}

function failed(envelope: RpcEnvelope): boolean {
	return envelope.error !== undefined || envelope.result?.isError === true;
}

// The local KV simulation persists between test runs, so every run writes to
// its own accounts and never collides with an earlier run's notes.
const run = `run-${Date.now().toString(36)}`;
const accountOf = (name: string) => `${run}-${name}`;

describe("resources and prompts", () => {
	it("lists and reads note://{id} resources", async () => {
		const templatesRes = await rpc("resources/templates/list", undefined, 500);
		const templates = (
			templatesRes.result as {
				resourceTemplates?: Array<{ uriTemplate: string }>;
			}
		)?.resourceTemplates ?? [];
		expect(templates).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ uriTemplate: "note://{id}" }),
			]),
		);

		const account = accountOf("res-foods");
		const createRes = await callTool(
			"create_note",
			{
				account,
				category: "pricing",
				content: "Send updated Q1 wholesale price list.",
			},
			501,
		);
		const createdId = String(structured(createRes).id);

		const listRes = await rpc("resources/list", undefined, 502);
		const resources = (
			listRes.result as {
				resources?: Array<{ uri: string; mimeType?: string }>;
			}
		)?.resources ?? [];
		expect(resources).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					uri: `note://${createdId}`,
					mimeType: "application/json",
				}),
			]),
		);

		const readRes = await rpc(
			"resources/read",
			{ uri: `note://${createdId}` },
			503,
		);
		const contents = (
			readRes.result as {
				contents?: Array<{ mimeType?: string; text: string }>;
			}
		)?.contents ?? [];
		expect(contents[0]?.mimeType).toBe("application/json");
		expect(JSON.parse(contents[0]?.text ?? "{}")).toMatchObject({
			id: createdId,
			account,
			category: "pricing",
		});
	});

	it("returns an error when reading a missing note resource", async () => {
		const readRes = await rpc(
			"resources/read",
			{ uri: "note://nonexistent-id" },
			504,
		);
		expect(readRes.error).toBeDefined();
	});

	it("lists and renders the summarize_notes prompt", async () => {
		const listRes = await rpc("prompts/list", undefined, 505);
		const prompts = (
			listRes.result as { prompts?: Array<{ name: string }> }
		)?.prompts ?? [];
		expect(prompts).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ name: "summarize_notes" }),
			]),
		);

		const account = accountOf("prompt-traders");
		await callTool(
			"create_note",
			{
				account,
				category: "follow-up",
				content: "Confirm delivery schedule on Monday.",
			},
			506,
		);

		const promptRes = await rpc(
			"prompts/get",
			{
				name: "summarize_notes",
				arguments: { category: "follow-up", account },
			},
			507,
		);
		const messages = (
			promptRes.result as {
				messages?: Array<{ role: string; content: { text: string } }>;
			}
		)?.messages ?? [];
		expect(messages).toHaveLength(1);
		expect(messages[0]?.role).toBe("user");
		expect(messages[0]?.content.text).toContain(account);
	});
});
