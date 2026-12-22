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

describe("factory freshness", () => {
	it("builds a distinct server per call, each registering the four notes tools", async () => {
		const first = createServer();
		const second = createServer();
		expect(first).not.toBe(second);

		const listed = await rpc("tools/list");
		const names = (listed.result as { tools?: Array<{ name: string }> })
			.tools?.map((tool) => tool.name) ?? [];
		expect(names.sort()).toEqual([
			"create_note",
			"delete_note",
			"get_note",
			"list_notes",
		]);
	});
});

describe("create_note and get_note", () => {
	it("stores a note in KV and returns it by ID", async () => {
		const created = await callTool(
			"create_note",
			{
				account: accountOf("alpha"),
				content: "Called Ali at Karachi Foods, wants a price list on Friday.",
				category: "call",
			},
			2,
		);
		expect(created.result?.isError).toBeFalsy();
		const id = String(structured(created).id);
		expect(id.length).toBeGreaterThan(0);

		const fetched = await callTool("get_note", { id }, 3);
		expect(fetched.result?.isError).toBeFalsy();
		expect(structured(fetched).content).toBe(
			"Called Ali at Karachi Foods, wants a price list on Friday.",
		);
		expect(structured(fetched).account).toBe(accountOf("alpha"));
		expect(structured(fetched).category).toBe("call");
	});

	it("rejects an invalid category through the input schema", async () => {
		const envelope = await callTool(
			"create_note",
			{ account: accountOf("alpha"), content: "text", category: "urgent" },
			4,
		);
		expect(failed(envelope)).toBe(true);
	});

	it("rejects empty content through the input schema", async () => {
		const envelope = await callTool(
			"create_note",
			{ account: accountOf("alpha"), content: "", category: "general" },
			5,
		);
		expect(failed(envelope)).toBe(true);
	});
});

describe("list_notes", () => {
	it("paginates with a cursor and filters by category", async () => {
		const account = accountOf("gamma");
		const ids: string[] = [];
		for (let i = 0; i < 12; i += 1) {
			const envelope = await callTool(
				"create_note",
				{ account, content: `General note number ${i}`, category: "general" },
				100 + i,
			);
			ids.push(String(structured(envelope).id));
		}
		const pricing = await callTool(
			"create_note",
			{ account, content: "Wants pricing", category: "pricing" },
			130,
		);
		const pricingId = String(structured(pricing).id);

		const firstPage = await callTool(
			"list_notes",
			{ account, limit: 5 },
			131,
		);
		expect(structured(firstPage).notes).toHaveLength(5);
		expect(structured(firstPage).total).toBe(13);
		const cursor = structured(firstPage).nextCursor;
		expect(typeof cursor).toBe("string");

		const secondPage = await callTool(
			"list_notes",
			{ account, limit: 5, cursor: String(cursor) },
			132,
		);
		expect(structured(secondPage).notes).toHaveLength(5);

		const byCategory = await callTool(
			"list_notes",
			{ account, category: "pricing" },
			133,
		);
		const filtered = structured(byCategory).notes as Array<{
			id: string;
		}>;
		expect(filtered).toHaveLength(1);
		expect(filtered[0]?.id).toBe(pricingId);
		expect(ids.length).toBe(12);
	});
});

describe("delete_note and missing notes", () => {
	it("deletes a note, then reports both follow-up lookups as recoverable errors", async () => {
		const account = accountOf("delta");
		const created = await callTool(
			"create_note",
			{ account, content: "Delete me", category: "follow-up" },
			6,
		);
		const id = String(structured(created).id);

		const deleted = await callTool("delete_note", { id }, 7);
		expect(structured(deleted).deleted).toBe(true);
		expect(structured(deleted).account).toBe(account);

		const gone = await callTool("get_note", { id }, 8);
		expect(gone.error).toBeUndefined();
		expect(gone.result?.isError).toBe(true);
		expect(textOf(gone)).toContain("No note with id");
		expect(textOf(gone)).toContain("list_notes");

		const again = await callTool("delete_note", { id }, 9);
		expect(again.result?.isError).toBe(true);
		expect(textOf(again)).toContain("No note with id");
	});
});

describe("statelessness under concurrency", () => {
	it("keeps 20 concurrent creations isolated and lists per account", async () => {
		const accounts = Array.from(
			{ length: 20 },
			(_, i) => accountOf(`iso-${String(i + 1).padStart(2, "0")}`),
		);

		const created = await Promise.all(
			accounts.map((account, i) =>
				callTool(
					"create_note",
					{ account, content: `Note for ${account}`, category: "general" },
					200 + i,
				),
			),
		);

		for (const [index, envelope] of created.entries()) {
			expect(envelope.result?.isError).toBeFalsy();
			const own = accounts[index];
			const content = String(structured(envelope).content);
			expect(content).toContain(own);
			for (const other of accounts) {
				if (other !== own) expect(content).not.toContain(other);
			}
		}

		const fetches = await Promise.all(
			created.map((envelope, i) =>
				callTool("get_note", { id: String(structured(envelope).id) }, 300 + i),
			),
		);
		for (const [index, envelope] of fetches.entries()) {
			expect(structured(envelope).content).toBe(
				`Note for ${accounts[index]}`,
			);
		}

		// An account filter must return only that account's note, never another's.
		const solo = await callTool(
			"list_notes",
			{ account: accounts[3] },
			400,
		);
		const listed = structured(solo).notes as Array<{ id: string; account: string }>;
		expect(listed).toHaveLength(1);
		expect(listed[0]?.account).toBe(accounts[3]);
	});
});
