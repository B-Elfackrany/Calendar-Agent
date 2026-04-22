import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { config as loadDotenv } from "dotenv";
import { z } from "zod";

// Walk up from this file to find the nearest .env (repo root).
// `npm run dev -w @calendar-agent/api` sets cwd to apps/api, so a plain
// `dotenv/config` would miss the root .env. This makes it cwd-independent.
(() => {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    const candidate = resolve(dir, ".env");
    if (existsSync(candidate)) {
      loadDotenv({ path: candidate });
      return;
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  loadDotenv();
})();

const trimmed = (schema: z.ZodType<string>) =>
  z.preprocess((v) => (typeof v === "string" ? v.trim() : v), schema);

const optionalString = z.preprocess(
  (v) => (typeof v === "string" && v.trim().length === 0 ? undefined : v),
  z.string().optional(),
);
const optionalUrl = z.preprocess(
  (v) => (typeof v === "string" && v.trim().length === 0 ? undefined : v),
  z.string().url().optional(),
);

const Env = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3000),

  API_KEY: trimmed(z.string().min(1, "API_KEY required (Google Gemini)")),
  LLM_MODEL: trimmed(z.string().min(1)).default("gemini-2.5-flash"),

  WEB_URL: trimmed(z.string().url()).default("http://localhost:5173"),

  GOOGLE_CLIENT_ID: optionalString,
  GOOGLE_CLIENT_SECRET: optionalString,
  GOOGLE_OAUTH_REDIRECT_URI: optionalUrl,

  DATABASE_URL: optionalString,
  SESSION_SECRET: optionalString,
  TOKEN_ENCRYPTION_KEY: optionalString,

  DATA_DIR: trimmed(z.string().min(1)).default("./data"),
});

export const env = Env.parse(process.env);
export type Env = z.infer<typeof Env>;

export function googleConfigured(): boolean {
  return Boolean(
    env.GOOGLE_CLIENT_ID &&
      env.GOOGLE_CLIENT_SECRET &&
      env.GOOGLE_OAUTH_REDIRECT_URI &&
      env.SESSION_SECRET &&
      env.TOKEN_ENCRYPTION_KEY,
  );
}
