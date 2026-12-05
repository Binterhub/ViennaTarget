import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

type SqlClient = ReturnType<typeof postgres>;
type AppDb = PostgresJsDatabase<typeof schema>;

const globalForDb = globalThis as unknown as {
  sql?: SqlClient;
  db?: AppDb;
};

function getDatabaseUrl() {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    throw new Error("DATABASE_URL is not configured");
  }
  return url;
}

function createClient(): SqlClient {
  return postgres(getDatabaseUrl(), {
    max: 10,
    idle_timeout: 20,
    prepare: false,
  });
}

function getSql(): SqlClient {
  if (!globalForDb.sql) {
    globalForDb.sql = createClient();
  }
  return globalForDb.sql;
}

function getDb(): AppDb {
  if (!globalForDb.db) {
    globalForDb.db = drizzle(getSql(), { schema });
  }
  return globalForDb.db;
}

/** Lazy SQL client — connects only on first use, not at import time. */
export const sql = new Proxy({} as SqlClient, {
  get(_target, prop, receiver) {
    const client = getSql();
    const value = Reflect.get(client, prop, receiver);
    return typeof value === "function" ? value.bind(client) : value;
  },
  apply(_target, thisArg, argArray) {
    const client = getSql() as unknown as (...args: unknown[]) => unknown;
    return client.apply(thisArg, argArray);
  },
}) as SqlClient;

/** Lazy Drizzle DB — safe to import during `next build` without DATABASE_URL. */
export const db = new Proxy({} as AppDb, {
  get(_target, prop, receiver) {
    const instance = getDb();
    const value = Reflect.get(instance, prop, receiver);
    return typeof value === "function" ? value.bind(instance) : value;
  },
}) as AppDb;
