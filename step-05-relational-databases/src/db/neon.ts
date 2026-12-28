import { neon } from "@neondatabase/serverless";

export interface NeonEnv {
	DATABASE_URL?: string;
}

export interface NeonQueryClient {
	query<T = Record<string, unknown>>(
		text: string,
		params?: ReadonlyArray<unknown>,
	): Promise<{ rows: Array<T> }>;
}

export async function withNeonClient<T>(
	env: object,
	fn: (client: NeonQueryClient) => Promise<T>,
): Promise<T> {
	const connectionString = (env as NeonEnv).DATABASE_URL;
	if (!connectionString) {
		throw new Error("DATABASE_URL is not configured.");
	}

	const sql = neon(connectionString);
	const client: NeonQueryClient = {
		async query<R = Record<string, unknown>>(text: string, params?: ReadonlyArray<unknown>) {
			const rows = await sql.query(text, [...(params ?? [])]);
			return { rows: rows as Array<R> };
		},
	};

	return fn(client);
}
