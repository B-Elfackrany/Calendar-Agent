import Database from "better-sqlite3";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { env } from "../env.js";

let dbInstance: Database.Database | null = null;

export function db(): Database.Database {
  if (dbInstance) return dbInstance;
  const dir = resolve(env.DATA_DIR);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "calendar-agent.db");
  const conn = new Database(file);
  conn.pragma("journal_mode = WAL");
  conn.pragma("foreign_keys = ON");
  conn.pragma("synchronous = NORMAL");
  applySchema(conn);
  dbInstance = conn;
  return conn;
}

function applySchema(conn: Database.Database) {
  const here = dirname(fileURLToPath(import.meta.url));
  const schemaPath = join(here, "schema.sql");
  const sql = readFileSync(schemaPath, "utf8");
  conn.exec(sql);
}

export function closeDb() {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}
