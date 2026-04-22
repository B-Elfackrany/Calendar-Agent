import Fastify from "fastify";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import { env, googleConfigured } from "./env.js";
import { extractRoute } from "./routes/extract.js";
import { authRoutes } from "./routes/auth.js";
import { meRoute } from "./routes/me.js";
import { createRoute } from "./routes/create.js";
import { db } from "./db/sqlite.js";

db();

const app = Fastify({
  logger: {
    level: env.NODE_ENV === "production" ? "info" : "debug",
  },
});

await app.register(cors, {
  origin: (origin, cb) => {
    if (!origin) return cb(null, true);
    if (origin === env.WEB_URL) return cb(null, true);
    if (origin.startsWith("chrome-extension://")) return cb(null, true);
    return cb(new Error(`origin not allowed: ${origin}`), false);
  },
  credentials: true,
});

await app.register(cookie, {
  secret: env.SESSION_SECRET ?? "dev-unsigned",
});

app.get("/health", async () => ({
  status: "ok",
  version: "0.0.0",
  env: env.NODE_ENV,
  model: env.LLM_MODEL,
  features: {
    llm: Boolean(env.API_KEY),
    google: googleConfigured(),
    db: Boolean(env.DATABASE_URL),
  },
}));

await app.register(extractRoute);
await app.register(authRoutes);
await app.register(meRoute);
await app.register(createRoute);

const start = async () => {
  try {
    await app.listen({ port: env.PORT, host: "127.0.0.1" });
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
};

start();
