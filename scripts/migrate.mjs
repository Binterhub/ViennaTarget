import { readdir, readFile } from "node:fs/promises";
import { config } from "dotenv";
import pg from "pg";

config();

const url = process.env.DATABASE_URL?.trim() ?? "";
const files = (await readdir("migrations").catch(() => []))
  .filter((f) => f.endsWith(".sql"))
  .sort();
if (url === "" || files.length === 0) {
  console.log("migrate: nothing to do");
  process.exit(0);
}
const client = new pg.Client({
  connectionString: process.env.DATABASE_URL_UNPOOLED?.trim() || url,
});
await client.connect();
try {
  await client.query("set lock_timeout = '60s'");
  await client.query("select pg_advisory_lock(7272741)");
  await client.query(
    "create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())"
  );
  const done = new Set(
    (await client.query("select name from schema_migrations")).rows.map(
      (r) => r.name
    )
  );

  // If core table already exists from drizzle-kit push, mark init as done.
  const existing = await client.query(
    "select to_regclass('public.validation_jobs') as reg"
  );
  if (existing.rows[0]?.reg && !done.has("001_init.sql")) {
    await client.query("insert into schema_migrations(name) values ($1)", [
      "001_init.sql",
    ]);
    done.add("001_init.sql");
    console.log("migrate: marked 001_init.sql applied (schema already present)");
  }

  for (const file of files.filter((f) => !done.has(f))) {
    const raw = await readFile(`migrations/${file}`, "utf8");
    const statements = raw
      .split(/-->\s*statement-breakpoint/g)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const statement of statements) {
      await client.query("begin");
      try {
        await client.query(statement);
        await client.query("commit");
      } catch (err) {
        await client.query("rollback");
        const code = err && typeof err === "object" ? err.code : "";
        if (code === "42P07" || code === "42710") {
          console.log("migrate: skip existing object in", file);
          continue;
        }
        throw err;
      }
    }
    await client.query("insert into schema_migrations(name) values ($1)", [
      file,
    ]);
    console.log("migrate: applied", file);
  }
} finally {
  await client.query("select pg_advisory_unlock(7272741)").catch(() => {});
  await client.end();
}
