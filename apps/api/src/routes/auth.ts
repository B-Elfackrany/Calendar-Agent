import type { FastifyInstance } from "fastify";
import { randomBytes } from "node:crypto";
import { env, googleConfigured } from "../env.js";
import {
  buildAuthUrl,
  exchangeCodeForTokens,
  fetchUserInfo,
} from "../services/google/client.js";
import { saveTokens } from "../services/tokens/store.js";
import { upsertUserByEmail } from "../services/users/store.js";
import { createSession, SESSION_COOKIE } from "../services/session/store.js";

const STATE_TTL_MS = 10 * 60 * 1000;
const states = new Map<string, { expiresAt: number }>();

function issueState(): string {
  sweepStates();
  const s = randomBytes(24).toString("base64url");
  states.set(s, { expiresAt: Date.now() + STATE_TTL_MS });
  return s;
}

function consumeState(s: string | undefined): boolean {
  sweepStates();
  if (!s) return false;
  const entry = states.get(s);
  if (!entry) return false;
  states.delete(s);
  return entry.expiresAt > Date.now();
}

function sweepStates() {
  const now = Date.now();
  for (const [s, e] of states.entries()) {
    if (e.expiresAt <= now) states.delete(s);
  }
}

export async function authRoutes(app: FastifyInstance) {
  app.get("/auth/google/start", async (_req, reply) => {
    if (!googleConfigured()) {
      reply.code(503);
      return { error: "google_not_configured" };
    }
    const state = issueState();
    const url = buildAuthUrl(state);
    return reply.redirect(url, 302);
  });

  app.get<{ Querystring: { code?: string; state?: string; error?: string } }>(
    "/auth/google/callback",
    async (req, reply) => {
      const { code, state, error } = req.query;
      if (error) {
        reply.code(400);
        return { error: "oauth_error", detail: error };
      }
      if (!googleConfigured()) {
        reply.code(503);
        return { error: "google_not_configured" };
      }
      if (!code || !consumeState(state)) {
        reply.code(400);
        return { error: "invalid_state_or_code" };
      }
      try {
        const tokens = await exchangeCodeForTokens(code);
        const info = await fetchUserInfo(tokens.accessToken);
        const user = upsertUserByEmail({
          email: info.email,
          timezone: "UTC",
          locale: info.locale ?? "en",
        });
        saveTokens(user.id, {
          accessToken: tokens.accessToken,
          refreshToken: tokens.refreshToken,
          scope: tokens.scope,
          expiryMs: tokens.expiryMs,
        });
        const sid = createSession(user.id);
        reply.setCookie(SESSION_COOKIE, sid, {
          path: "/",
          httpOnly: true,
          // SameSite=none + Secure required for the Chrome extension origin to
          // send the cookie cross-site. Chrome treats localhost as a secure
          // context, so Secure=true works over http during local dev.
          sameSite: "none",
          secure: true,
          maxAge: 60 * 60 * 24 * 30,
        });
        return reply.redirect(env.WEB_URL, 302);
      } catch (err) {
        req.log.error({ err }, "oauth callback failed");
        reply.code(500);
        return {
          error: "oauth_exchange_failed",
          message: err instanceof Error ? err.message : String(err),
        };
      }
    },
  );
}
