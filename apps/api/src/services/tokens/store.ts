import { decrypt, encrypt } from "../crypto/aes-gcm.js";
import { db } from "../../db/sqlite.js";

export interface GoogleTokens {
  accessToken: string;
  refreshToken: string | null;
  scope: string;
  expiryMs: number;
}

interface Row {
  user_id: string;
  access_token_enc: string;
  refresh_token_enc: string | null;
  scope: string;
  expiry_ms: number;
  updated_at: number;
}

export function saveTokens(userId: string, tokens: GoogleTokens) {
  db()
    .prepare(
      `INSERT INTO google_connections
         (user_id, access_token_enc, refresh_token_enc, scope, expiry_ms, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         access_token_enc = excluded.access_token_enc,
         refresh_token_enc = excluded.refresh_token_enc,
         scope = excluded.scope,
         expiry_ms = excluded.expiry_ms,
         updated_at = excluded.updated_at`,
    )
    .run(
      userId,
      encrypt(tokens.accessToken),
      tokens.refreshToken ? encrypt(tokens.refreshToken) : null,
      tokens.scope,
      tokens.expiryMs,
      Date.now(),
    );
}

export function getTokens(userId: string): GoogleTokens | null {
  const r = db()
    .prepare<[string], Row>("SELECT * FROM google_connections WHERE user_id = ?")
    .get(userId);
  if (!r) return null;
  return {
    accessToken: decrypt(r.access_token_enc),
    refreshToken: r.refresh_token_enc ? decrypt(r.refresh_token_enc) : null,
    scope: r.scope,
    expiryMs: r.expiry_ms,
  };
}

export function updateAccessToken(userId: string, accessToken: string, expiryMs: number) {
  db()
    .prepare(
      `UPDATE google_connections
         SET access_token_enc = ?, expiry_ms = ?, updated_at = ?
       WHERE user_id = ?`,
    )
    .run(encrypt(accessToken), expiryMs, Date.now(), userId);
}
