import { google } from "googleapis";
import type { OAuth2Client } from "google-auth-library";
import { env } from "../../env.js";
import { getTokens, saveTokens, updateAccessToken } from "../tokens/store.js";

export const GOOGLE_SCOPES = [
  "openid",
  "email",
  "profile",
  "https://www.googleapis.com/auth/calendar.events",
];

function requireGoogleConfig() {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.GOOGLE_OAUTH_REDIRECT_URI) {
    throw new Error("Google OAuth not configured (GOOGLE_CLIENT_ID / SECRET / REDIRECT_URI)");
  }
  return {
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    redirectUri: env.GOOGLE_OAUTH_REDIRECT_URI,
  };
}

export function makeOAuthClient(): OAuth2Client {
  const cfg = requireGoogleConfig();
  return new google.auth.OAuth2(cfg.clientId, cfg.clientSecret, cfg.redirectUri);
}

export function buildAuthUrl(state: string): string {
  const client = makeOAuthClient();
  return client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: GOOGLE_SCOPES,
    state,
    include_granted_scopes: true,
  });
}

export async function exchangeCodeForTokens(code: string): Promise<{
  accessToken: string;
  refreshToken: string | null;
  scope: string;
  expiryMs: number;
  idToken: string | null;
}> {
  const client = makeOAuthClient();
  const { tokens } = await client.getToken(code);
  if (!tokens.access_token) throw new Error("no access_token in token response");
  return {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token ?? null,
    scope: tokens.scope ?? GOOGLE_SCOPES.join(" "),
    expiryMs: tokens.expiry_date ?? Date.now() + 55 * 60 * 1000,
    idToken: tokens.id_token ?? null,
  };
}

export async function fetchUserInfo(accessToken: string): Promise<{
  email: string;
  locale: string | null;
}> {
  const client = makeOAuthClient();
  client.setCredentials({ access_token: accessToken });
  const oauth2 = google.oauth2({ version: "v2", auth: client });
  const res = await oauth2.userinfo.get();
  const email = res.data.email;
  if (!email) throw new Error("userinfo missing email");
  return { email, locale: res.data.locale ?? null };
}

export async function getAuthorizedClient(userId: string): Promise<OAuth2Client> {
  const stored = getTokens(userId);
  if (!stored) throw new Error("not connected");
  const client = makeOAuthClient();
  const credentials: Parameters<OAuth2Client["setCredentials"]>[0] = {
    access_token: stored.accessToken,
    expiry_date: stored.expiryMs,
    scope: stored.scope,
  };
  if (stored.refreshToken) credentials.refresh_token = stored.refreshToken;
  client.setCredentials(credentials);
  client.on("tokens", (t) => {
    if (t.access_token) {
      updateAccessToken(userId, t.access_token, t.expiry_date ?? Date.now() + 55 * 60 * 1000);
    }
    if (t.refresh_token) {
      saveTokens(userId, {
        accessToken: t.access_token ?? stored.accessToken,
        refreshToken: t.refresh_token,
        scope: t.scope ?? stored.scope,
        expiryMs: t.expiry_date ?? Date.now() + 55 * 60 * 1000,
      });
    }
  });
  return client;
}
