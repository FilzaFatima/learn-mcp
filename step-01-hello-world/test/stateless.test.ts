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
	return JSON.parse(dataLine ? dataLine.slice("data: ".length) : text) as RpcEnvelope;
}

function callTool(name: string, args: Record<string, unknown>, id: number) {
	return rpc("tools/call", { name, arguments: args }, id);
}

function textOf(envelope: RpcEnvelope): string {
	return envelope.result?.content?.map((part) => part.text).join("\n") ?? "";
}

describe("factory freshness", () => {
	it("builds a distinct server per call, each registering both tools", async () => {
		const first = createServer();
		const second = createServer();
		expect(first).not.toBe(second);

		// The registrations run inside the factory, so every fresh server the
		// handler builds serves the same two tools to every request.
		const listed = await rpc("tools/list");
		const names = (listed.result as { tools?: Array<{ name: string }> })
			.tools?.map((tool) => tool.name) ?? [];
		expect(names.sort()).toEqual(["get_time", "greet"]);
	});
});

describe("greet", () => {
	it("returns the caller's own name in text and structured content", async () => {
		const envelope = await callTool("greet", { name: "Ayesha" }, 2);
		expect(envelope.result?.isError).toBeFalsy();
		expect(envelope.result?.structuredContent?.greeting).toContain("Ayesha");
		expect(textOf(envelope)).toContain("Hello, Ayesha!");
	});

	it("keeps 20 concurrent requests isolated from each other", async () => {
		// Zero-pad so no name is a substring of another ("requester-1" would
		// otherwise falsely trip the leak check inside "requester-10").
		const names = Array.from(
			{ length: 20 },
			(_, i) => `requester-${String(i + 1).padStart(2, "0")}`,
		);
		const envelopes = await Promise.all(
			names.map((name, i) => callTool("greet", { name }, 100 + i)),
		);

		for (const [index, envelope] of envelopes.entries()) {
			const greeting = String(
				envelope.result?.structuredContent?.greeting ?? "",
			);
			const own = names[index];
			expect(envelope.result?.isError).toBeFalsy();
			// Its own name must be present...
			expect(greeting).toContain(own);
			// ...and no other request's name may leak into this response.
			for (const other of names) {
				if (other !== own) expect(greeting).not.toContain(other);
			}
		}
	});

	it("rejects an empty name through the input schema", async () => {
		const envelope = await callTool("greet", { name: "" }, 3);
		const failed =
			envelope.error !== undefined || envelope.result?.isError === true;
		expect(failed).toBe(true);
	});
});

describe("get_time", () => {
	it("returns the requested zone and an ISO timestamp", async () => {
		const envelope = await callTool(
			"get_time",
			{ timezone: "Asia/Karachi" },
			4,
		);
		expect(envelope.result?.isError).toBeFalsy();
		expect(envelope.result?.structuredContent?.timezone).toBe(
			"Asia/Karachi",
		);
		expect(String(envelope.result?.structuredContent?.isoTime)).toMatch(
			/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/,
		);
	});

	it("returns a recoverable tool error for an unknown IANA timezone", async () => {
		const envelope = await callTool(
			"get_time",
			{ timezone: "Mars/Olympus" },
			5,
		);
		expect(envelope.error).toBeUndefined();
		expect(envelope.result?.isError).toBe(true);
		expect(textOf(envelope)).toContain("Unknown timezone 'Mars/Olympus'");
	});
});
