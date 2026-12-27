import { env } from "cloudflare:workers";
import { z } from "zod";

// Notes are persisted in Workers KV (env.NOTES) and strictly partitioned by
// both company (`organizationId`) and authenticated user (`userId`).

export const NOTE_CATEGORIES = [
	"call",
	"follow-up",
	"pricing",
	"general",
] as const;
export type NoteCategory = (typeof NOTE_CATEGORIES)[number];

export interface TenantScope {
	organizationId: string;
	userId: string;
}

export const noteRecordSchema = z.object({
	id: z.string(),
	organizationId: z.string(),
	userId: z.string(),
	account: z.string(),
	category: z.enum(NOTE_CATEGORIES),
	content: z.string(),
	createdAt: z.string(),
	updatedAt: z.string(),
});
export type NoteRecord = z.infer<typeof noteRecordSchema>;

const noteIdListSchema = z.array(z.string());

// KV layout:
//   org:<orgId>:user:<userId>:note:<uuid>               -> full note record JSON
//   org:<orgId>:user:<userId>:account:<encoded account> -> JSON array of note IDs
const scopePrefix = (scope: TenantScope) =>
	`org:${scope.organizationId}:user:${scope.userId}`;

const noteKey = (scope: TenantScope, id: string) =>
	`${scopePrefix(scope)}:note:${id}`;

const accountKey = (scope: TenantScope, account: string) =>
	`${scopePrefix(scope)}:account:${encodeURIComponent(account.trim())}`;

function parseNote(raw: unknown): NoteRecord | undefined {
	const parsed = noteRecordSchema.safeParse(raw);
	return parsed.success ? parsed.data : undefined;
}

async function readIndexIds(key: string): Promise<string[]> {
	const raw = await env.NOTES.get(key, "json");
	const parsed = noteIdListSchema.safeParse(raw);
	return parsed.success ? parsed.data : [];
}

async function writeIndexIds(key: string, ids: string[]): Promise<void> {
	await env.NOTES.put(key, JSON.stringify(ids));
}

async function accountIndexKeys(scope: TenantScope): Promise<string[]> {
	const keys: string[] = [];
	const prefix = `${scopePrefix(scope)}:account:`;
	let cursor: string | undefined;
	do {
		const page = await env.NOTES.list({ prefix, cursor });
		keys.push(...page.keys.map((key) => key.name));
		cursor = page.list_complete ? undefined : page.cursor;
	} while (cursor !== undefined);
	return keys;
}

export async function createNote(
	scope: TenantScope,
	input: {
		account: string;
		category: NoteCategory;
		content: string;
	},
): Promise<NoteRecord> {
	const now = new Date().toISOString();
	const record: NoteRecord = {
		id: crypto.randomUUID(),
		organizationId: scope.organizationId,
		userId: scope.userId,
		account: input.account.trim(),
		category: input.category,
		content: input.content,
		createdAt: now,
		updatedAt: now,
	};
	await env.NOTES.put(noteKey(scope, record.id), JSON.stringify(record));

	const key = accountKey(scope, record.account);
	const ids = await readIndexIds(key);
	if (!ids.includes(record.id)) {
		await writeIndexIds(key, [...ids, record.id]);
	}
	return record;
}

export async function getNote(
	scope: TenantScope,
	id: string,
): Promise<NoteRecord | undefined> {
	const raw = await env.NOTES.get(noteKey(scope, id), "json");
	const parsed = parseNote(raw);
	if (
		!parsed ||
		parsed.organizationId !== scope.organizationId ||
		parsed.userId !== scope.userId
	) {
		return undefined;
	}
	return parsed;
}

export async function deleteNote(
	scope: TenantScope,
	id: string,
): Promise<NoteRecord | undefined> {
	const record = await getNote(scope, id);
	if (!record) return undefined;
	await env.NOTES.delete(noteKey(scope, id));

	const key = accountKey(scope, record.account);
	const ids = (await readIndexIds(key)).filter((existing) => existing !== id);
	await writeIndexIds(key, ids);
	return record;
}

export async function listNotes(
	scope: TenantScope,
	filter: {
		account?: string;
		category?: NoteCategory;
	},
): Promise<NoteRecord[]> {
	const keys = filter.account
		? [accountKey(scope, filter.account)]
		: await accountIndexKeys(scope);

	const ids: string[] = [];
	for (const key of keys) ids.push(...(await readIndexIds(key)));

	const records: NoteRecord[] = [];
	for (const id of ids) {
		const record = await getNote(scope, id);
		if (record && (!filter.category || record.category === filter.category)) {
			records.push(record);
		}
	}
	return records.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function notePreview(record: NoteRecord): {
	id: string;
	account: string;
	category: NoteCategory;
	preview: string;
	createdAt: string;
} {
	const clipped = record.content.slice(0, 80);
	return {
		id: record.id,
		account: record.account,
		category: record.category,
		preview: record.content.length > 80 ? `${clipped}…` : clipped,
		createdAt: record.createdAt,
	};
}
