import { env } from "cloudflare:workers";
import { z } from "zod";

// The notes live only in Workers KV (env.NOTES), never in module memory:
// any copy of this Worker can answer any request, so shared state that must
// survive between calls belongs in a store every copy can reach.

export const NOTE_CATEGORIES = [
	"call",
	"follow-up",
	"pricing",
	"general",
] as const;
export type NoteCategory = (typeof NOTE_CATEGORIES)[number];

export const noteRecordSchema = z.object({
	id: z.string(),
	account: z.string(),
	category: z.enum(NOTE_CATEGORIES),
	content: z.string(),
	createdAt: z.string(),
	updatedAt: z.string(),
});
export type NoteRecord = z.infer<typeof noteRecordSchema>;

const noteIdListSchema = z.array(z.string());

// KV layout:
//   note:<uuid>                  -> the full note record as JSON
//   account:<encoded account>    -> JSON array of that account's note IDs
// The per-account index keeps list_notes cheap and get_note a single lookup.
const noteKey = (id: string) => `note:${id}`;
const accountKey = (account: string) =>
	`account:${encodeURIComponent(account.trim())}`;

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

async function accountIndexKeys(): Promise<string[]> {
	const keys: string[] = [];
	let cursor: string | undefined;
	do {
		const page = await env.NOTES.list({ prefix: "account:", cursor });
		keys.push(...page.keys.map((key) => key.name));
		cursor = page.list_complete ? undefined : page.cursor;
	} while (cursor !== undefined);
	return keys;
}

export async function createNote(input: {
	account: string;
	category: NoteCategory;
	content: string;
}): Promise<NoteRecord> {
	const now = new Date().toISOString();
	const record: NoteRecord = {
		id: crypto.randomUUID(),
		account: input.account.trim(),
		category: input.category,
		content: input.content,
		createdAt: now,
		updatedAt: now,
	};
	await env.NOTES.put(noteKey(record.id), JSON.stringify(record));

	// Last-write-wins on the index is the known trade-off of KV for a notes
	// demo; step 5's database is where concurrent writes become transactional.
	const key = accountKey(record.account);
	const ids = await readIndexIds(key);
	if (!ids.includes(record.id)) {
		await writeIndexIds(key, [...ids, record.id]);
	}
	return record;
}

export async function getNote(id: string): Promise<NoteRecord | undefined> {
	const raw = await env.NOTES.get(noteKey(id), "json");
	return parseNote(raw);
}

export async function deleteNote(
	id: string,
): Promise<NoteRecord | undefined> {
	const record = await getNote(id);
	if (!record) return undefined;
	await env.NOTES.delete(noteKey(id));

	const key = accountKey(record.account);
	const ids = (await readIndexIds(key)).filter(
		(existing) => existing !== id,
	);
	await writeIndexIds(key, ids);
	return record;
}

export async function listNotes(filter: {
	account?: string;
	category?: NoteCategory;
}): Promise<NoteRecord[]> {
	const keys = filter.account
		? [accountKey(filter.account)]
		: await accountIndexKeys();

	const ids: string[] = [];
	for (const key of keys) ids.push(...(await readIndexIds(key)));

	const records: NoteRecord[] = [];
	for (const id of ids) {
		const record = await getNote(id);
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
		preview:
			record.content.length > 80 ? `${clipped}…` : clipped,
		createdAt: record.createdAt,
	};
}
