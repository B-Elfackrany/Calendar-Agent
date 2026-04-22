# Skills Log

A running log of (a) Claude Code skills used on this project and what they did well / badly, and (b) custom skills we create under `.claude/skills/` as recurring tasks emerge.

The rule: **don't build a skill until the same task has been done by hand at least twice.** Premature skills are dead weight.

---

## Used

| Date | Skill | Used for | Verdict |
|---|---|---|---|
| 2026-04-21 | (none yet) | — | — |

---

## Custom skills (to build when the trigger fires)

Candidates from DESIGN.md §15, with the trigger that promotes each from "idea" to "build now":

| Skill | Trigger to build |
|---|---|
| `extract-eval` | Second time we tweak the extraction prompt and want to check regressions against fixtures |
| `new-endpoint` | Third Fastify route scaffolded by hand |
| `prisma-migrate` | Second migration; or first footgun where we almost migrate against the wrong DB |
| `extension-reload` | Second manual rebuild-and-reload cycle |
| `parse-sample` | Second time debugging extraction by posting raw text to localhost |

---

## Learnings

Notes captured as we work. Each entry: *What we learned, where it applies, how to act on it.*

### 2026-04-21 — npm workspaces + Fastify 5 + Node 24 boots clean
- 59 packages, 7s install, 0 vulns. `tsc` build succeeds for both workspaces. `/health` returns in ~7ms.
- Fastify 5 wants Node ≥ 20; Node 24.14 on this machine is fine.
- **Act on it:** we didn't need pnpm/Turborepo at this size. Stay on npm workspaces until build latency becomes painful.

### 2026-04-21 — Workspace cross-imports need a build step
- `apps/api` depends on `@calendar-agent/shared-types` with `"*"`; npm symlinks `node_modules/@calendar-agent/shared-types` to the package's dir. The package ships `dist/` and that's what consumers resolve.
- That means **`shared-types` must be built before `api` can typecheck** any code that imports it. Fine for now; if it gets annoying add a root `"predev": "npm -w @calendar-agent/shared-types run build"` or switch to a TS project-references setup.
- **Act on it:** at M1 when `api` starts importing schemas, add that `predev` hook before debugging mysterious "cannot find module" errors.

### 2026-04-21 — OpenRouter free model IDs are not stable
- Defaulted to `google/gemini-2.0-flash-exp:free`; OpenRouter returned `404 No endpoints found` — the model had been pulled.
- The real source of truth is `GET https://openrouter.ai/api/v1/models`, filtered to `:free` and `supported_parameters` containing `tools`. That gave ~14 live options.
- Picked `openai/gpt-oss-120b:free` (OpenAI's open-weight release, native tool-call format). Worked first try; returned well-structured extraction on the Le Grand Rex flyer.
- **Act on it:** if `extract-event` starts returning `llm_extraction_failed` with a 404 cause, re-query `/models` first — don't assume rate-limit or prompt bug.
- **Skill candidate:** a `check-models` script in `tools/` that prints current free+tools models + ctx length + pricing. Promote to a proper skill after the second time we need to do this by hand.

### 2026-04-21 — GPT-OSS 120B on OpenRouter free tier: good quality, ~15s latency
- The Le Grand Rex extraction came back clean on the first call: model correctly split meeting time (17:30) from venue start (18:15), flagged the NYU/Paris location tension in `ambiguities`, and returned `confidence: 0.85` appropriately.
- Call latency: ~15.4s end-to-end. That's the free-tier queue + a 120B-param model. Fine for batch/async flows; borderline for "paste → instant preview" UX.
- **Act on it:** revisit at M2 once the review UI exists — if the wait feels bad, try `meta-llama/llama-3.3-70b-instruct:free` or `z-ai/glm-4.5-air:free` for speed, or bite the bullet and set `LLM_MODEL=openai/gpt-4o-mini` on a paid key.

### 2026-04-21 — Windows bash: `A && B &` backgrounds the whole chain, so `$!` ≠ server PID
- Pattern `node server.js > log 2>&1 &` via Bash tool: `$!` returns the subshell PID, not node's. `taskkill //F //PID $!` kills the subshell and **orphans the node process**, which keeps holding the port.
- The next test run then hits the old stale binary on port 3000 and is extremely confusing to debug.
- **Act on it:** always resolve the real PID with `netstat -ano | grep ":3000" | grep LISTENING | awk '{print $5}'` before killing. Candidate skill: a `kill-port <port>` helper; build once we've hit this a second time.

### 2026-04-21 — `zod-to-json-schema` output needs a cast for OpenAI SDK tool `parameters`
- SDK's `FunctionParameters` type has an index signature; the library's return type is `{}`-ish so tsc rejects it.
- Fix: cast the resolved schema to `Record<string, unknown>` at the tool site.
- Not a bug in either lib — just a type-system mismatch worth remembering.

### 2026-04-22 — `better-sqlite3` 11.x installs clean on Windows + Node 24 (no Visual Studio needed)
- Concern: native module compile on Windows usually means installing VS Build Tools.
- Reality: 11.7.0 ships prebuilts for win32-x64 / Node 24.x via `prebuild-install`. `npm install` finished in ~47s with zero compiler output — just download + extract.
- The `prebuild-install` deprecation warning is noisy but irrelevant; the prebuilt binary still works.
- **Act on it:** don't preemptively switch to `node:sqlite` (experimental, requires `--experimental-sqlite` flag, fragile across Node minors). Stay on `better-sqlite3` until a prebuilt is missing.

### 2026-04-22 — `dotenv/config` is cwd-relative and that bites `npm run -w`
- `dotenv/config` reads `.env` from `process.cwd()`. Both `cd apps/api && npm start` *and* the root `npm run dev:api` (which is `npm run dev -w @calendar-agent/api`) put cwd inside `apps/api`. There is no `.env` there — startup explodes with Zod "Required" on every required var.
- Initial workaround was "always launch from repo root", but `-w` made that wrong too.
- **Real fix (now in `apps/api/src/env.ts`):** walk up from `import.meta.url` to find the nearest `.env`, then `dotenv.config({ path })`. cwd-independent — works via `-w`, from any subdir, and for the dist/ smoke test.
- **Act on it:** any new app workspace that imports env should reuse the same walk-up loader, not `import "dotenv/config"`. If we eventually add per-app `.env`, the loader can stop at the first one it finds (already does).

### 2026-04-22 — Chrome extension cookie auth across `chrome-extension://` → `localhost:3000` works only with `SameSite=None; Secure`
- The extension origin is `chrome-extension://<id>`; the API is `http://localhost:3000`. That's a cross-site request, so a `SameSite=lax` cookie is dropped silently.
- Fix: `secure: true` + `sameSite: "none"`. Chrome treats `localhost` as a secure context, so `Secure` works even over plain http.
- Forget either flag and the cookie is ghosted: `/me` keeps returning `{connected:false}` no matter how many times the user OAuths.
- **Act on it:** if extension is "stuck disconnected", check DevTools → Application → Cookies for `ca_sid` on `http://localhost:3000`. Missing means cookie attrs are wrong; present means `credentials: 'include'` is missing on the fetch.

### 2026-04-22 — `tsc -b` for the Vite "node" tsconfig (vite.config.ts) needs `allowImportingTsExtensions`
- We split `tsconfig.app.json` (popup code, allowImportingTsExtensions:true) and `tsconfig.node.json` (vite.config.ts + manifest.config.ts).
- The node tsconfig also imports a `.ts` file (`./manifest.config.ts`) — without `allowImportingTsExtensions:true` *also on the node tsconfig*, `tsc -b` fails with TS5097 even though Vite itself doesn't care.
- **Act on it:** when adding any TS file imported by `vite.config.ts`, both tsconfigs must agree on the flag.

### 2026-04-22 — Gemini's function-calling parameters reject vanilla JSON Schema (sanitizer required)
- Feeding `zod-to-json-schema(target: "openApi3")` output directly to `@google/genai`'s `functionDeclarations[].parameters` 400s on any `format: "uri"` (Gemini supports only `enum` and `date-time`).
- It also dislikes `$schema` keys and lowercase `type` strings — Gemini's schema uses uppercase enum members (`Type.STRING`, etc.).
- Fix: a tiny `walk(node)` sanitizer that drops disallowed keys and uppercases `type` strings before constructing the function declaration.
- **Act on it:** if extraction starts failing with a 400 right after a Zod schema change, the new validator probably emitted a JSON Schema keyword Gemini doesn't accept. Add it to the sanitizer's drop-list rather than weakening the Zod schema.

### 2026-04-22 — Module-level call to a function defined later TDZs in ESM
- `extract.ts` had `const TOOL_PARAMETERS = sanitizeForGemini(baseParams)` *above* the `const ALLOWED_TYPES = ...` it depends on. Function declarations hoist; `const` does not, so the call hit a `ReferenceError: Cannot access 'ALLOWED_TYPES' before initialization` at import time — the API never even started.
- **Act on it:** when a top-level `const X = f()` initializer reaches into other module-level `const`s, define those `const`s first. Or wrap the initializer in a function and call it lazily (zero-arg memo).

### 2026-04-22 — curl on Windows bash mangles non-ASCII payload byte length
- `curl -d '{"rawText":"text with — em dash"}'` produces `FST_ERR_CTP_INVALID_CONTENT_LENGTH` on Fastify because Windows bash silently re-encodes the em-dash, so the byte length doesn't match the announced Content-Length.
- Fix: `curl --data-binary @- <<'EOF' ... EOF` — heredoc + `--data-binary` skip both mangling and the auto Content-Length recomputation foot-gun.
- **Act on it:** for any Fastify smoke test that may include a non-ASCII char (em-dash, accented chars, smart quotes), default to the heredoc form. Candidate skill: `parse-sample` from DESIGN.md §15 should always use this.
