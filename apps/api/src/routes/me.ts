import type { FastifyInstance } from "fastify";
import { getUser } from "../services/users/store.js";
import { resolveSession, SESSION_COOKIE } from "../services/session/store.js";
import { getTokens } from "../services/tokens/store.js";

export async function meRoute(app: FastifyInstance) {
  app.get("/me", async (req) => {
    const sid = req.cookies[SESSION_COOKIE];
    const userId = resolveSession(sid);
    if (!userId) return { connected: false, email: null, timezone: null };
    const user = getUser(userId);
    if (!user) return { connected: false, email: null, timezone: null };
    const hasTokens = getTokens(userId) !== null;
    return {
      connected: hasTokens,
      email: user.email,
      timezone: user.timezone,
    };
  });
}
