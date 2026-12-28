import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";

const { Client } = pg;
const __dirname = import.meta.dirname;
const migrationsDir = path.resolve(__dirname, "..", "db", "migrations");

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
	console.error("Missing DATABASE_URL. Set it in .dev.vars or your environment.");
	process.exit(1);
}

const client = new Client({ connectionString });
client.on("error", (err) => {
	console.error("Postgres client error:", err.message);
});

await client.connect();

try {
	await client.query(`
CREATE TABLE IF NOT EXISTS public.schema_migrations (
filename text PRIMARY KEY,
checksum text NOT NULL,
applied_at timestamptz NOT NULL DEFAULT now()
);
`);

	const files = (await readdir(migrationsDir)).filter((f) => f.endsWith(".sql")).sort();

	let appliedCount = 0;
	let skippedCount = 0;

	for (const filename of files) {
		const sql = (await readFile(path.join(migrationsDir, filename), "utf8")).replace(/^\uFEFF/, "");
		const checksum = createHash("sha256").update(sql, "utf8").digest("hex");

		const existing = await client.query(
			"SELECT checksum FROM public.schema_migrations WHERE filename = $1",
			[filename],
		);

		if (existing.rows.length > 0) {
			if (existing.rows[0].checksum !== checksum) {
				throw new Error(
					`Refusing to continue: ${filename} was modified after it was already applied.`,
				);
			}
			skippedCount += 1;
			continue;
		}

		await client.query("BEGIN");
		try {
			await client.query(sql);
			await client.query(
				"INSERT INTO public.schema_migrations (filename, checksum) VALUES ($1, $2)",
				[filename, checksum],
			);
			await client.query("COMMIT");
			appliedCount += 1;
			console.log(`Applied ${filename}`);
		} catch (error) {
			await client.query("ROLLBACK");
			throw error;
		}
	}

	console.log(
		`Migrations complete: ${appliedCount} applied, ${skippedCount} already applied, ${files.length} total.`,
	);
} finally {
	await client.end();
}
