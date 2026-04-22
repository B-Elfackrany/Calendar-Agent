# Decisions Log

Short, dated, one-entry-per-decision. If a decision is reversed, add a new entry rather than editing the old one.

---

## 2026-04-21 — Rename disk folder to `calendar-agent`

The on-disk folder `Downloads/calender agent` (misspelled, with a space) will be renamed to `calendar-agent`.

**Why:** spaces in paths break many Node/Windows tools; the misspelling is confusing.

**Execution:** the monorepo is scaffolded in place. Rename the outer folder manually when the IDE/terminal holding it as CWD is closed:

```powershell
Rename-Item "C:\Users\MegaStore\Downloads\calender agent" "calendar-agent"
```

Nothing inside the repo references the outer folder name, so rename is a no-op for the code.

---

## 2026-04-21 — LLM: Claude Haiku 4.5 (not Gemini Flash)  *[superseded — see next entry]*

Original plan was Claude Haiku 4.5 via `@anthropic-ai/sdk`. Superseded same day in favor of OpenRouter (below) for free-tier access.

---

## 2026-04-21 — LLM: OpenRouter with swappable free model

Switched from direct Anthropic to **OpenRouter** (`https://openrouter.ai/api/v1`), which is OpenAI-API-compatible.

**Why:** user has an OpenRouter key and can hit free-tier models through it (Claude Haiku direct API is not free even on the Anthropic Pro plan). OpenRouter also means the model is a config flip, not a code change — useful when a given free model gets rate-limited, deprecated, or starts failing tool calls.

**How to apply:**
- SDK: `openai` npm package, `baseURL = OPENROUTER_BASE_URL`, `apiKey = API_KEY`.
- Structured output: **tool calling** with a forced `tool_choice` on a single `record_event` function whose `parameters` are our Zod schema run through `zod-to-json-schema`. More models support tool calls than support strict `response_format: json_schema`, so tools are the portable path.
- Default model: `openai/gpt-oss-120b:free`. (Tried `google/gemini-2.0-flash-exp:free` first — OpenRouter returned `404 No endpoints found`, it's been removed from the free catalog. Reality-checked `/models` and picked a current free model with `supported_parameters: tools`.) GPT-OSS is OpenAI's open-weight release, so tool-call format adherence is native and tight.
- **Fallback models** (if default is rate-limited or drops tool calls): `meta-llama/llama-3.3-70b-instruct:free`, `z-ai/glm-4.5-air:free`, `minimax/minimax-m2.5:free`, or upgrade to a paid tier like `anthropic/claude-haiku-4.5` on the same key.
- **When picking a new free model**, sanity-check it's still listed with tools support via: `curl -s https://openrouter.ai/api/v1/models | jq '.data[] | select(.id | endswith(":free")) | select(.supported_parameters|index("tools")) | .id'`
- OpenRouter recommends sending `HTTP-Referer` and `X-Title` headers for leaderboard attribution — harmless, we'll include them.
- Known free-tier caveats: low rpm, daily token caps, occasional 5xx. The extraction call retries once on transient errors.

Env vars: `API_KEY` (OpenRouter), `OPENROUTER_BASE_URL` (default `https://openrouter.ai/api/v1`), `LLM_MODEL` (default `google/gemini-2.0-flash-exp:free`).

---

## 2026-04-21 — Hosting: local-only for now, free-tier target for later

v1 runs on the user's machine:
- Postgres: local Docker container (`postgres:16`).
- API: `pnpm dev` / `npm run dev` on `http://localhost:3000`.
- Web review UI: Vite dev server on `http://localhost:5173`.
- Extension: loaded unpacked into Chrome, pointing at `localhost:3000`.

**Free-tier candidates for later (opinionated):**

| Option | Fit | Trade-off |
|---|---|---|
| **Fly.io** | Node/Fastify + managed Postgres, region choice, always-on | Requires CC on signup; free allowance is small but real |
| **Render** | One-click Node deploys, free Postgres (90-day expiry) | Free web services spin down → cold starts hurt UX |
| **Railway** | Great DX for Node + Postgres | "Free" is really a trial credit; burns out in ~a month |
| **Vercel + Neon** | Vercel serverless fns + Neon Postgres both have real free tiers | Fastify doesn't fit Vercel's fn model cleanly; we'd swap to Next.js API routes or Hono |
| **Deno Deploy + Neon** | Real free tier, edge-fast | Would force a stack rewrite |

**Recommendation when we ship publicly:** Fly.io first (least rewrite), fall back to Vercel-style if Fly's free limits bite. Decision deferred to post-M6.

---

## 2026-04-21 — Package manager: npm workspaces (not pnpm/Turborepo)

**Why:** ships with Node, no extra install step, workspace support is mature enough for a 3-app / 4-package repo. Turborepo's caching pays off at 10+ packages — premature here.

Revisit if build times cross ~30s.

---

## 2026-04-22 — LLM: Google Gemini direct (not OpenRouter)

Switched from OpenRouter back to **Google Gemini's first-party API** (`@google/genai`), default model `gemini-2.5-flash`.

**Why:**
- OpenRouter free-tier model IDs kept churning (the original `google/gemini-2.0-flash-exp:free` was already pulled within a day of picking it).
- The user couldn't reliably auth with the OpenRouter+Anthropic-Haiku path either, and Gemini's free tier is generous and stable enough for this app's traffic.
- Gemini's function-calling spec is the original — no compatibility shim layer between us and it.

**How to apply:**
- SDK: `@google/genai` (the unified SDK that replaced `@google/generative-ai`).
- Structured output via **function calling** with `toolConfig.functionCallingConfig.mode = ANY` + `allowedFunctionNames: ["record_event"]`. Tool params are our Zod schema run through `zod-to-json-schema` → a small Gemini-specific sanitizer.
- The sanitizer strips `format: "uri"`, `additionalProperties`, `default`, `$schema` and uppercases `type` strings. Without it Gemini rejects the schema with a 400 (`signup_url`'s `format: "uri"` is the usual offender).
- Default model `gemini-2.5-flash`. Override with `LLM_MODEL=gemini-2.5-pro` etc.
- Env var stays `API_KEY` (now a Gemini key) — no rename to keep migration trivial.

**Removed:** `openai` npm package, `OPENROUTER_BASE_URL` env var. `zod-to-json-schema` stays — still useful as the Zod → JSON Schema bridge.

**Cost / latency observed (gemini-2.5-flash, 2026-04-22):** the AMC sample extracts in ~7.4s end-to-end. Free tier covers this comfortably.

---

## 2026-04-22 — DB: SQLite (better-sqlite3), not Postgres+Prisma — for now

DESIGN.md §8 specifies Postgres + Prisma. Swapping to **SQLite via `better-sqlite3`** for M4.

**Why:**
- "Local-only for now" (see hosting decision above) means a single user on a single machine. Postgres-in-Docker + Prisma migrations is meaningful infra for what is, today, an audit log measured in kilobytes.
- `better-sqlite3` is a single file at `./data/calendar-agent.db`, synchronous API (zero callback noise in services), prebuilt binaries on Windows x64. Zero infra to run.
- The schema is the same shape as the Prisma model in DESIGN.md §8, so porting later is a copy-the-DDL job, not a rewrite.

**How to apply:**
- Use raw SQL + `better-sqlite3` prepared statements. No ORM. The query surface is small (~10 statements); an ORM is overhead.
- Schema lives in `apps/api/src/db/schema.sql`, applied idempotently on boot via `db.exec(schema)`.
- DB file path: `${DATA_DIR}/calendar-agent.db`, default `./data`. Gitignored.
- When we deploy publicly: introduce `prisma/` + Postgres at that point, use the same column names so app code is untouched.

**Trade-offs accepted:**
- No connection pooling story (single-process, single-writer — fine for one user).
- No migrations framework — for v1 we accept "edit schema.sql, blow away the dev db". Add a real migration tool when we ship.

---

## 2026-04-21 — Build the review UI as a web page *before* the extension

Per DESIGN.md §12 (M2), the first user-facing surface is a web page at `/review`, not the Chrome extension popup. Iterating on an extension is slow (reload cycle, MV3 quirks). The popup in M5 reuses the same React component.

**How to apply:** when building review UI, factor the card into a shared component from day one so the extension can import it without a rewrite.
