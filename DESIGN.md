# Calendar Agent — Design Document

Version: 0.1 (pre-implementation)
Status: draft, ready for review
Owner: bae9098@nyu.edu
Source spec: [instructions.md](instructions.md)

---

## 1. Overview

Calendar Agent turns raw human-written announcements (email, WhatsApp, flyer text, webpage selections) into Google Calendar events with the fewest possible clicks. The user pastes or right-clicks text; the system extracts a structured event candidate, shows a review card, and on confirmation creates the event on the user's primary Google Calendar.

**Primary user value:** remove the manual transcription step between "I see an event" and "it's on my calendar."

**Reliability contract:** the LLM never produces a Google Calendar payload directly. It emits a constrained extraction JSON; a deterministic backend layer normalizes, gates on confidence, and builds the Calendar payload.

---

## 2. Goals and Non-goals

### v1 Goals

- Paste text into a popup and get a reviewable event candidate in under ~3 seconds.
- Right-click selected text in any page → same flow, pre-filled.
- Create a Google Calendar event on the user's primary calendar after a single confirmation click.
- Never silently invent a date, time, or venue.
- Keep an audit trail: raw text → extracted JSON → normalized JSON → inserted event id.

### Non-goals (v1)

- Gmail/WhatsApp inbox polling.
- Automatic page scraping beyond the selected text.
- Natural-language edits ("move 30 min later").
- Multi-calendar selection UI (default to primary).
- Recurrence rules (RRULE).
- ICS export.
- Conflict/de-dupe detection (v1.1).

---

## 3. High-Level Architecture

```
┌──────────────────────┐     HTTPS + cookie session     ┌──────────────────────────┐
│ Chrome Extension MV3 │ ─────────────────────────────▶ │ Backend (Node/TS/Fastify)│
│  popup + ctx menu    │                                │  auth · extract · create │
└──────────────────────┘                                └────────────┬─────────────┘
                                                                     │
                                  ┌──────────────────────────────────┼──────────────────────────┐
                                  ▼                                  ▼                          ▼
                        ┌──────────────────┐              ┌────────────────────┐     ┌────────────────────┐
                        │ Gemini Flash     │              │ Google Calendar    │     │ Postgres           │
                        │ (structured out) │              │ API (events:insert)│     │ users/tokens/audit │
                        └──────────────────┘              └────────────────────┘     └────────────────────┘
```

**Why this split:** keeping secrets (Gemini key, Google OAuth client secret, refresh tokens) and policy (confidence gating, normalization) on the backend lets us later add a web UI or mobile client without rewriting logic, and keeps the extension scope tiny.

---

## 4. Components

### 4.1 Chrome Extension (Manifest V3)

| Piece | Purpose |
|---|---|
| `manifest.json` | MV3 config, minimum permissions |
| `background.ts` (service worker) | Context-menu registration, message routing, auth session check |
| `popup/` (React + Vite + Tailwind) | Paste box, review card, create/edit/cancel buttons |
| `content.ts` *(optional, v1.1)* | Only if page-level capture beyond selection is needed |

**Permissions (minimum):**
- `storage` — cache session token + user prefs (timezone override)
- `contextMenus` — right-click "Add to Calendar"
- `activeTab` — read the selected text + page title/URL on user gesture

No broad host permissions in v1.

### 4.2 Backend (Node.js + TypeScript + Fastify)

| Module | Purpose |
|---|---|
| `routes/auth.*` | Google OAuth initiate + callback, session cookie issue |
| `routes/extract.*` | `POST /extract-event` — LLM call + normalization |
| `routes/create.*` | `POST /create-event` — Calendar insertion |
| `services/llm` | Gemini Flash client + prompt + schema enforcement |
| `services/normalize` | Date/time parsing, timezone inference, confidence adjustment |
| `services/gcal` | Google Calendar client wrapper |
| `services/tokens` | Refresh-token rotation, encryption at rest |
| `db/` | Prisma schema + migrations |
| `lib/audit` | Append-only logging of extraction + insertion |

### 4.3 External services

- **Gemini Flash** via structured-output mode (strict JSON schema).
- **Google Calendar API** via official Node client.
- **Postgres** (local dev via Docker; managed in prod).

---

## 5. Core Contracts

### 5.1 LLM extraction schema (output from Gemini)

```jsonc
{
  "title": "string",
  "description": "string",
  "date_candidates": [
    { "raw": "Thursday, April 23rd", "iso_date": "2026-04-23", "confidence": 0.98 }
  ],
  "start_time_local": "HH:mm | null",
  "end_time_local": "HH:mm | null",
  "meeting_time_local": "HH:mm | null",
  "timezone": "IANA tz | null",
  "location_name": "string | null",
  "location_address": "string | null",
  "meeting_point": "string | null",
  "signup_url": "string | null",
  "organizer": "string | null",
  "notes": ["string"],
  "ambiguities": ["string"],
  "confidence": 0.0
}
```

Validated with Zod on receipt. Rejected payloads → fall back to manual-entry state.

### 5.2 Google Calendar payload (produced by deterministic mapper)

```jsonc
{
  "summary": "Michael screening at Le Grand Rex",
  "location": "Le Grand Rex Theatre, Paris",
  "description": "...mirrors notes + meeting point + signup link...",
  "start": { "dateTime": "2026-04-23T18:15:00+02:00", "timeZone": "Europe/Paris" },
  "end":   { "dateTime": "2026-04-23T20:45:00+02:00", "timeZone": "Europe/Paris" }
}
```

### 5.3 Prompt contract (inputs the LLM sees)

- `rawText`
- `now` (ISO with offset)
- `userTimezone` (IANA)
- optional `pageTitle`, `pageUrl`

System behavior: extract only facts present, infer only when necessary, mark inferred fields, never invent missing date/time/venue, return an ambiguities list.

---

## 6. Time-Handling Rules

Most failures will land here. The normalizer is pure code, not LLM:

1. **Explicit ISO date in `date_candidates`** wins over any relative phrase.
2. **Relative dates** ("next Thursday") resolved against `now` in `userTimezone`. If the phrase is ambiguous at a week boundary (e.g., "next Thursday" said on a Thursday), add an ambiguity flag and drop confidence by 0.25.
3. **Missing year** → assume the next occurrence ≥ `now`.
4. **Missing timezone** → default to `userTimezone`; flag it.
5. **Missing end time** → infer from category defaults (cinema 2h30, meal 1h30, talk 1h, default 1h); mark `endInferred: true`.
6. **Meeting time vs venue start** (e.g., meet at NYU 17:30 → theatre at 18:15):
   - **MVP default:** one event at **venue_start**; meeting time goes in description.
   - Support a `startPolicy` override at create time: `venue_start | meeting_time | two_events` (two_events deferred to v1.1).
7. **Doors-open vs event-start** — treat "event starts" > "doors open"; flag both if both present.
8. **RSVP/deadline dates** must not be mistaken for event dates; detect keywords ("RSVP by", "deadline", "register by") in raw text and exclude those from `date_candidates`.

Library: Luxon (timezone-aware).

---

## 7. Confidence Model

Final confidence = `model_confidence - sum(backend_deductions)` (clamped to [0, 1]).

Backend deductions:

| Condition | Deduction |
|---|---|
| No resolvable date | -0.5 |
| No start time | -0.4 |
| Multiple candidate dates with no clear winner | -0.25 |
| Ambiguous venue/time split | -0.15 |
| Timezone inferred | -0.05 |
| End time inferred | -0.05 |

Gates:

- `≥ 0.9` → **create-ready** (one-click create).
- `0.7–0.9` → **review required** (fields editable, create disabled until confirm).
- `< 0.7` → **manual confirmation required** (explicit "I've checked this" tick).

Hard blockers (never auto-create regardless of score):
- no valid date
- no valid start time
- raw text contains "TBD", "tentative", "date TBC"

---

## 8. Data Model (Postgres, Prisma)

```prisma
model User {
  id         String   @id @default(cuid())
  email      String   @unique
  timezone   String   // IANA
  locale     String   // e.g. en-US
  createdAt  DateTime @default(now())
  google     GoogleConnection?
  messages   RawMessage[]
}

model GoogleConnection {
  userId       String   @id
  accessToken  String   // encrypted
  refreshToken String   // encrypted
  scope        String
  expiry       DateTime
  user         User     @relation(fields: [userId], references: [id])
}

model RawMessage {
  id         String   @id @default(cuid())
  userId     String
  sourceType String   // paste | selection | gmail | page
  rawText    String
  pageUrl    String?
  pageTitle  String?
  createdAt  DateTime @default(now())
  extracted  ExtractedEvent[]
  user       User     @relation(fields: [userId], references: [id])
}

model ExtractedEvent {
  id             String   @id @default(cuid())
  rawMessageId   String
  extractedJson  Json     // raw LLM output
  normalizedJson Json     // after deterministic layer
  confidence     Float
  status         String   // pending_review | approved | rejected | inserted
  createdAt      DateTime @default(now())
  raw            RawMessage @relation(fields: [rawMessageId], references: [id])
  insertion      CalendarInsertion?
}

model CalendarInsertion {
  id               String   @id @default(cuid())
  extractedEventId String   @unique
  googleEventId    String
  calendarId       String
  insertedAt       DateTime @default(now())
  extracted        ExtractedEvent @relation(fields: [extractedEventId], references: [id])
}
```

Tokens stored encrypted (AES-GCM, key from env). Raw text kept for audit + correction feedback.

---

## 9. API Surface (v1)

All endpoints require session cookie except `/auth/*`.

### `GET /auth/google/start` → 302
Redirects to Google consent screen. Scope: `https://www.googleapis.com/auth/calendar.events`.

### `GET /auth/google/callback`
Exchanges code, stores tokens, issues session cookie, redirects to extension/web success page.

### `POST /extract-event`
```jsonc
// request
{
  "rawText": "...",
  "pageTitle": "...",
  "pageUrl": "...",
  "userTimezone": "Europe/Paris",
  "now": "2026-04-21T12:00:00+02:00"
}
// response
{
  "candidateId": "evt_123",
  "candidate": { /* normalizedJson */ },
  "confidence": 0.91,
  "requiresReview": true,
  "warnings": ["End time inferred (2h30 default)"],
  "blockers": []
}
```

### `POST /create-event`
```jsonc
// request
{
  "candidateId": "evt_123",
  "confirmedEdits": {
    "startPolicy": "venue_start",
    "summary": "Michael screening at Le Grand Rex",
    "start": { "dateTime": "...", "timeZone": "..." },
    "end":   { "dateTime": "...", "timeZone": "..." }
  }
}
// response
{ "status": "created", "googleEventId": "abc123", "htmlLink": "https://..." }
```

### `GET /me`
Returns `{ email, timezone, connected: boolean }` for the extension to render its header.

---

## 10. Auth Flow

1. Extension checks `GET /me`.
2. If `connected: false`, extension opens `/auth/google/start` in a new tab.
3. Google returns user to `/auth/google/callback`.
4. Backend exchanges code, encrypts + stores refresh token, sets an HttpOnly session cookie on the backend domain.
5. Extension polls `/me` (or listens for a postMessage from a success page) until `connected: true`.

**Why backend-owned OAuth:** refresh tokens live server-side, rotated transparently; multi-client support (extension today, web tomorrow) without re-plumbing auth.

---

## 11. Failure Modes We Handle Explicitly

| Case | Behavior |
|---|---|
| "next Thursday" at week boundary | Ambiguity flag, -0.25 confidence, review required |
| No year in text | Resolve to next occurrence ≥ now, -0.05 |
| Multiple dates in one blurb | List all in `date_candidates`, UI shows picker |
| RSVP deadline mis-detected as event date | Keyword filter in normalizer excludes it |
| "Doors 18:00, show 18:15" | Prefer show time; both in description |
| Campus meet-up vs venue start | `startPolicy` field; default to venue |
| No end time | Category default, `endInferred: true` badge in UI |
| Duplicate paste within 10 min | Return existing `candidateId` instead of re-calling LLM |
| French/English mixed | Prompt is language-agnostic; Luxon handles locales |
| LLM returns invalid JSON | Retry once with stricter system instruction, then fall through to manual-entry form |

---

## 12. MVP Scope and Milestones

**M0 — Contracts and scaffolding** *(day 1–2)*
- Decide monorepo name/structure; rename disk folder if needed.
- Workspace setup: pnpm + Turborepo or plain npm workspaces.
- `packages/shared-types` with the extraction schema (Zod).
- Empty Fastify app, health check, Prisma init.

**M1 — Extraction endpoint** *(day 3–5)*
- `POST /extract-event` with Gemini Flash + Zod + normalizer.
- Golden-file tests with 10 real-world samples (including the NYU/Le Grand Rex example).

**M2 — Review UI (web page first, not extension)** *(day 6–7)*
- Minimal React page at `/review` that POSTs to `/extract-event` and renders the card.
- Easier to iterate than an extension; we port to popup in M5.

**M3 — Google OAuth + Calendar insert** *(day 8–10)*
- `/auth/google/*`, token storage, `POST /create-event`.
- End-to-end manual smoke test: paste text in web UI → review → create.

**M4 — Persistence + audit** *(day 11)*
- Prisma models, raw/extracted/insertion tables.
- `/me`, dedupe-by-raw-text within 10 min.

**M5 — Chrome extension MV3** *(day 12–14)*
- Popup reuses the web review card (build it once as a shared component).
- Context menu on selected text.
- Session bridge to backend.

**M6 — Polish** *(day 15+)*
- Error toasts, loading states, empty states.
- Keyboard shortcut (`⌘⇧K`) to open popup with clipboard.
- Small telemetry (counts only, no raw text off-host).

Ship criterion for v1: the original "Michael screening at Le Grand Rex" announcement goes from clipboard to calendar in ≤ 3 clicks.

---

## 13. Repo Layout

```
/calendar-agent
  /apps
    /extension         # Chrome MV3 (React + Vite)
    /web               # Review UI + OAuth landing page (Vite + React)
    /api               # Fastify backend
  /packages
    /shared-types      # Zod schemas, TS types (single source of truth)
    /prompt-contracts  # System prompts, example-based eval harness
    /date-normalizer   # Pure functions + unit tests (Luxon)
    /google-calendar   # Calendar client wrapper
  /docs
    DESIGN.md          # this file
  /tools
    /eval              # LLM extraction golden-file runner
```

> The on-disk folder is currently `c:\Users\MegaStore\Downloads\calender agent` (misspelled, with a space). Before scaffolding, either rename it to `calendar-agent` or keep the outer directory as-is and place the monorepo at a subpath. **Recommendation:** rename — spaces in paths interact badly with many Node tools.

---

## 14. Open Questions

**Resolved 2026-04-21** (see [docs/DECISIONS.md](docs/DECISIONS.md)):
- ~~Rename folder → `calendar-agent`~~ ✅ yes; scaffold in place, user renames when IDE is closed.
- ~~LLM choice~~ ✅ **Claude Haiku 4.5** via `@anthropic-ai/sdk`, tool-use for structured output.
- ~~Hosting v1~~ ✅ local-only; Fly.io as the free-tier target when we go public.
- ~~Package manager~~ ✅ npm workspaces.

Still open:

1. **Secrets management in prod** — decide at M6 (likely Fly secrets or a `.env` on the host).
2. **User accounts** — is the first-class identity the Google account itself, or a separate user id? (Design assumes separate cuid, linked 1:1 — confirm at M3.)
3. **Timezone source of truth** — browser locale on first session, overridable in prefs. Confirm at M2.
4. **Extension distribution** — unpacked for dev, Chrome Web Store later; privacy policy drafted when we submit.

---

## 15. Tooling: Claude Code skills to add as we go

As we hit recurring dev tasks, we'll add custom skills to `.claude/skills/` in the repo. Candidates, in order of likely value:

1. **`extract-eval`** — run the golden-file harness on `packages/prompt-contracts/fixtures/*.txt`, diff against expected extraction JSON, report regressions. Useful every time we tweak the prompt.
2. **`new-endpoint`** — scaffold a Fastify route + Zod input/output + a test file, wired into the router. Useful during M1–M3.
3. **`prisma-migrate`** — run `prisma migrate dev` with a guarded prompt for the migration name + a check that the dev DB is not prod.
4. **`extension-reload`** — rebuild the extension and print the `chrome://extensions` reload hint. Useful during M5.
5. **`parse-sample`** — paste raw event text, hit a local `/extract-event`, pretty-print the candidate + confidence + warnings. Debugging aid.

We will not build these upfront; they'll be added the moment the same task is done twice by hand.

---

## 16. What this document does *not* cover

- UI visual design (colors, typography).
- Billing / quotas.
- Rate limiting (trivial in v1: per-session token bucket).
- Mobile clients.
- Bulk import.
- Calendar de-duplication (planned v1.1).

---

**Next action:** confirm §14 open questions, then start M0.
