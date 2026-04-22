# calendar-agent

Paste raw event text → structured extraction (Google Gemini, function-calling) → human review → Google Calendar event.

See [docs/DESIGN.md](docs/DESIGN.md) for the full design, [docs/DECISIONS.md](docs/DECISIONS.md) for the decision log, [docs/SKILLS.md](docs/SKILLS.md) for the skills log, and [instructions.md](instructions.md) for the original product spec.

## Status

- **M0–M4 done**: extraction + normalization + OAuth + Google Calendar insert + SQLite persistence + audit log.
- **M5 done**: Chrome MV3 extension with popup, context-menu, keyboard shortcut, clipboard prefill.
- **M6 partial**: clipboard prefill + keyboard shortcut shipped; toast/web-store polish deferred.

## Local setup

### 1. Prereqs

- Node.js ≥ 20.11 (tested on 24)
- A Google Cloud project with the **Google Calendar API** + **People API** enabled
- An OAuth 2.0 client (Web application) with redirect URI `http://localhost:3000/auth/google/callback`
- An OpenRouter API key (free models work)

### 2. Install

```bash
npm install
```

### 3. Env

```bash
cp .env.example .env
```

Fill `.env` with:

| key | how to get it |
|---|---|
| `API_KEY` | OpenRouter dashboard → Keys |
| `GOOGLE_CLIENT_ID` | Google Cloud Console → APIs & Services → Credentials → your OAuth client |
| `GOOGLE_CLIENT_SECRET` | same client |
| `SESSION_SECRET` | `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` |
| `TOKEN_ENCRYPTION_KEY` | same one-liner — must be a 32-byte base64 value |

`GOOGLE_OAUTH_REDIRECT_URI`, `DATA_DIR`, `WEB_URL`, `LLM_MODEL`, `PORT`, `NODE_ENV` already have working defaults.

`/health` reports which features are wired:
```bash
curl http://localhost:3000/health
# → {"features":{"llm":true,"google":true,"db":true}}
```

### 4. Run the API

```bash
npm run dev:api
# → http://localhost:3000/health
```

The SQLite file is created on first boot at `./data/calendar-agent.db`.

### 5. Run the web review UI (optional, alternative to extension)

```bash
npm run dev:web
# → http://localhost:5173
```

### 6. Run the Chrome extension

```bash
# Build it (or `npm run dev:ext` for HMR-ish dev mode).
npm run build:ext
```

Then in Chrome:
1. Visit `chrome://extensions`
2. Enable **Developer mode** (top right)
3. Click **Load unpacked**, pick `apps/extension/dist`
4. The toolbar icon now opens the popup. Right-click selected text → **Add to Calendar**. Keyboard shortcut: `Ctrl+Shift+K` (`⌘⇧K` on macOS).

First time: click **Connect Google** in the popup, complete consent in the new tab, return to the popup — you'll see your email next to the title.

## Layout

```
apps/
  api/          Fastify backend (extract + create + persistence + audit)
  web/          Review UI (Vite + React, M2)
  extension/    Chrome MV3 (M5)
packages/
  shared-types/ Zod schemas + TS types (single source of truth)
docs/
  DESIGN.md
  DECISIONS.md
  SKILLS.md
data/           # gitignored — SQLite file + WAL/SHM lives here
```

## Useful commands

```bash
npm run typecheck            # all workspaces
npm run build                # all workspaces
npm run build:ext            # just the extension
npm run dev:api              # backend
npm run dev:web              # web review UI
npm run dev:ext              # extension HMR
```

## Inspecting the SQLite audit log

```bash
sqlite3 data/calendar-agent.db
# > .tables
# > SELECT id, source_type, substr(raw_text, 1, 60), created_at FROM raw_messages ORDER BY created_at DESC LIMIT 10;
# > SELECT id, status, final_confidence FROM extracted_events ORDER BY created_at DESC LIMIT 10;
# > SELECT * FROM calendar_insertions ORDER BY inserted_at DESC LIMIT 10;
```
