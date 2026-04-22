import { nanoid } from "nanoid";
import { db } from "../../db/sqlite.js";

export interface User {
  id: string;
  email: string;
  timezone: string;
  locale: string;
  createdAt: number;
}

interface Row {
  id: string;
  email: string;
  timezone: string;
  locale: string;
  created_at: number;
}

function rowToUser(r: Row): User {
  return {
    id: r.id,
    email: r.email,
    timezone: r.timezone,
    locale: r.locale,
    createdAt: r.created_at,
  };
}

export function upsertUserByEmail(params: {
  email: string;
  timezone: string;
  locale: string;
}): User {
  const conn = db();
  const existing = conn
    .prepare<[string], Row>("SELECT * FROM users WHERE email = ?")
    .get(params.email);
  if (existing) return rowToUser(existing);

  const id = `usr_${nanoid(12)}`;
  const createdAt = Date.now();
  conn
    .prepare(
      `INSERT INTO users (id, email, timezone, locale, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .run(id, params.email, params.timezone, params.locale, createdAt);
  return { id, email: params.email, timezone: params.timezone, locale: params.locale, createdAt };
}

export function getUser(id: string): User | null {
  const row = db()
    .prepare<[string], Row>("SELECT * FROM users WHERE id = ?")
    .get(id);
  return row ? rowToUser(row) : null;
}
