import { randomBytes } from "node:crypto";
import { db } from "../../db/sqlite.js";

const TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function createSession(userId: string): string {
  sweep();
  const sid = randomBytes(32).toString("base64url");
  const now = Date.now();
  db()
    .prepare(
      `INSERT INTO sessions (sid, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)`,
    )
    .run(sid, userId, now + TTL_MS, now);
  return sid;
}

export function resolveSession(sid: string | undefined): string | null {
  if (!sid) return null;
  const row = db()
    .prepare<[string], { user_id: string; expires_at: number }>(
      "SELECT user_id, expires_at FROM sessions WHERE sid = ?",
    )
    .get(sid);
  if (!row) return null;
  if (row.expires_at <= Date.now()) {
    db().prepare("DELETE FROM sessions WHERE sid = ?").run(sid);
    return null;
  }
  return row.user_id;
}

export function destroySession(sid: string | undefined) {
  if (!sid) return;
  db().prepare("DELETE FROM sessions WHERE sid = ?").run(sid);
}

let lastSweep = 0;
function sweep() {
  const now = Date.now();
  if (now - lastSweep < 60_000) return;
  lastSweep = now;
  db().prepare("DELETE FROM sessions WHERE expires_at <= ?").run(now);
}

export const SESSION_COOKIE = "ca_sid";
