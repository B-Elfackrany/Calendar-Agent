Product definition

Input:

User sends raw text, copied from email / WhatsApp / announcement / flyer / webpage.

Output:

App extracts:
title
description
start datetime
end datetime or duration guess
timezone
location
meeting point
organizer
signup link
confidence
ambiguities
Then creates a Google Calendar event.
If confidence is low, it asks for a one-tap confirmation or correction before insert.
Correct product shape
v1

Two entry points:

Chrome extension
Right-click selected text → “Add to Calendar”
Popup with pasted text box
Optional “capture current page title + URL”
Web inbox / API
POST raw text to backend
Backend extracts event JSON
User reviews
Backend inserts into Google Calendar

This avoids putting too much logic and too many secrets in the extension.

Architecture
Frontend

Chrome extension

Popup UI
Context menu on selected text
Content script only if needed for page scraping
Background service worker for routing/messages/store under Manifest V3.
Backend
Node.js with Express or Fastify
Auth/session layer
Google OAuth callback handler
Calendar integration service
LLM extraction service
Audit/logging layer
External services
Gemini Flash for extraction
Google Calendar API for event creation
Database for users/tokens/jobs
Database

Use Postgres.

Core tables:

users
google_accounts
calendar_connections
raw_messages
extracted_events
event_insertions
correction_feedback
Recommended flow
Flow A: paste text manually
User pastes text.
Backend sends prompt to Gemini with a strict JSON schema.
Gemini returns structured event candidate.
Backend validates schema.
Backend runs normalization:
parse date/time
infer timezone
map “next Thursday” against user locale/current date
detect missing end time
extract links
If confidence >= threshold:
show review card
user clicks create
Backend calls Google Calendar events.insert.
Flow B: one-click from selected text
User highlights announcement text in browser.
Extension sends selected text + page URL + page title to backend.
Same extraction pipeline.
Popup shows parsed preview.
Click “Create event”.
Core design principle

Do not let the model write arbitrary Calendar payloads directly.

Use a two-step contract:

Step 1: extraction

Gemini returns only this schema:

{
  "title": "string",
  "description": "string",
  "date_candidates": [
    {
      "raw": "Thursday, April 23rd",
      "iso_date": "2026-04-23",
      "confidence": 0.98
    }
  ],
  "start_time_local": "18:15",
  "end_time_local": null,
  "meeting_time_local": "17:30",
  "timezone": "Europe/Paris",
  "location_name": "Le Grand Rex Theatre",
  "location_address": "optional string",
  "meeting_point": "NYU Campus",
  "signup_url": "string or null",
  "organizer": "string or null",
  "notes": [
    "brand new Salle Infinite"
  ],
  "ambiguities": [
    "No explicit event end time"
  ],
  "confidence": 0.91
}
Step 2: deterministic mapper

Your backend converts that into the Google Calendar payload:

{
  "summary": "Michael screening at Le Grand Rex",
  "location": "Le Grand Rex Theatre, Paris",
  "description": "...",
  "start": { "dateTime": "2026-04-23T18:15:00+02:00", "timeZone": "Europe/Paris" },
  "end": { "dateTime": "2026-04-23T20:45:00+02:00", "timeZone": "Europe/Paris" }
}

This separation is what makes the app reliable.

Time-handling rules

This is where most failures happen.

Your normalization layer must handle:

explicit dates: “April 23rd”
relative dates: “next Thursday”
missing year
missing timezone
missing end time
meeting time vs event start time
transport buffers

Rules:

If a venue arrival time is explicit, use that as event start unless user chooses “meet-up” as start.
If both meeting time and venue start exist, create either:
one event containing both in description, or
two events: “Meet at NYU Campus” and “Screening at Le Grand Rex”
Default MVP: one event, with meeting point in description.
Missing end time:
infer from category defaults
cinema screening default: 2h to 3h unless exact runtime found later
mark inferred end time internally
UX design
Popup card

Show:

Event title
Date
Start / end
Location
Notes
Confidence
Warning badges

Buttons:

Create
Edit
Cancel
Low-confidence mode

If extraction is uncertain:

show editable fields
do not auto-create
High-confidence mode

Auto-fill and allow one-click create.

Confidence model

Use simple gating:

> 0.9: create-ready
0.7–0.9: review required
< 0.7: manual confirmation required

Confidence should be computed from both:

model confidence
backend rule checks

Example deductions:

no date: -0.5
no start time: -0.4
multiple candidate dates: -0.25
ambiguous venue/time split: -0.15
Chrome extension scope

Use the extension for capture, not for business logic.

Needed pieces:

manifest.json
popup page
background service worker
context menu registration
storage for session/local prefs via chrome.storage if needed.

Minimal permissions:

storage
contextMenus
activeTab
maybe scripting if you inject a content script only when needed

Avoid broad host permissions unless you actually need page scraping.

Auth design

Use Google OAuth on the backend.

Reason:

web app OAuth is the standard path for getting user authorization to access Google APIs.
Storing refresh tokens server-side is easier to manage than inside an extension.
You can support multiple clients later: Chrome extension, web app, mobile.

Scopes:

minimum: Calendar event creation scope
later: read scope if you want de-duplication or clash detection
LLM extraction design

Use structured output with a strict schema. Gemini’s structured outputs and function calling are designed for this pattern.

System behavior:

Extract only facts present in text
Infer only when necessary
Mark inferred fields explicitly
Never invent missing venue/date/time
Return ambiguity list

Prompt contract:

Input:
raw text
current datetime
user timezone
page title/url if available
Output:
strict JSON schema only
Event creation policy

Your backend should never create an event if:

no valid date
no valid start time
conflicting dates with low confidence
text clearly says “tentative” or “TBD” without specifics

Instead it should generate a draft candidate.

Data model
User
- id
- email
- timezone
- locale

GoogleConnection
- user_id
- access_token
- refresh_token
- scope
- expiry

RawMessage
- id
- user_id
- source_type   // paste, selection, gmail, page
- raw_text
- page_url
- page_title
- created_at

ExtractedEvent
- id
- raw_message_id
- extracted_json
- normalized_json
- confidence
- status        // pending_review, approved, rejected, inserted

CalendarInsertion
- id
- extracted_event_id
- google_event_id
- inserted_at
- calendar_id
MVP spec
Must-have
Paste text into popup
Gemini extraction to strict JSON
Human review screen
Google login
Create Google Calendar event
Basic error handling
Save event history
Should-have
Right-click selected text
Detect URLs in text
Link included in description
Timezone preference
Duplicate prevention
Later
Gmail integration
Auto-monitor inbox
WhatsApp Web parsing
Page scraping
Batch extraction from newsletter emails
ICS export
Multi-calendar selection
natural language edits: “move this 30 min later”
Recommended stack
Frontend
Chrome extension UI: React + Vite
Tailwind for popup UI
Backend
Node.js + TypeScript
Fastify
Zod for schema validation
PostgreSQL
Prisma or Drizzle
Google APIs client
Gemini SDK or direct REST
Date/time
Luxon or date-fns + timezone support
Sample behavior on your example

From the announcement, the system should extract roughly:

title: Michael screening
date: 2026-04-23
meet time: 17:30
start time at theatre: 18:15
location: Le Grand Rex Theatre, Paris
sublocation: Salle Infinite
meeting point: NYU Campus
signup link: missing
end time: inferred or left blank pending review

Then create either:

Option 1: one event

Michael screening at Le Grand Rex
Start: 2026-04-23 17:30 or 18:15, depending on your chosen policy
Description includes:

meet on NYU Campus at 5:30 PM
arrive at theatre at 6:15 PM
screening in Salle Infinite
signup link if present
Option 2: better model

Two events:

Meet at NYU Campus for Michael screening — 17:30
Michael screening at Le Grand Rex — 18:15

Best MVP choice: one event plus structured notes. Simpler.

Failure cases to design now

You need explicit handling for:

“next Thursday” near week boundaries
pasted text with no year
multiple dates in one announcement
RSVP deadline mistaken for event date
“doors open” vs “event starts”
campus meetup vs actual venue
no end time
duplicate pastes
French and English mixed text
Project folders
/calendar-agent
  /apps
    /extension
    /web
    /api
  /packages
    /shared-types
    /prompt-contracts
    /date-normalizer
    /google-calendar
API shape
POST /extract-event

Input:

{
  "rawText": "...",
  "pageTitle": "...",
  "pageUrl": "...",
  "userTimezone": "Europe/Paris",
  "now": "2026-04-21T12:00:00+02:00"
}

Output:

{
  "candidate": { "...": "..." },
  "requiresReview": true,
  "warnings": ["Missing end time"]
}
POST /create-event

Input:

{
  "candidateId": "evt_123",
  "confirmedEdits": {
    "startPolicy": "venue_start"
  }
}

Output:

{
  "status": "created",
  "googleEventId": "..."
}
Development order
Define extraction schema
Build backend extractor endpoint
Build review UI
Implement Google OAuth
Implement Calendar insertion
Add Chrome extension capture
Add de-dupe and correction feedback
Add background automations later
Design verdict

The right first version is:

Chrome extension for capture + backend for extraction/auth/calendar actions + Gemini Flash for structured extraction + Google Calendar API for insertion

Not:

pure extension-only
model directly calling Calendar without validation
no-review fully autonomous mode in v1
Non-negotiable constraints
structured output only
deterministic normalization layer
confirmation gate before insert
backend-owned OAuth/token storage
audit log of extracted vs inserted event
First milestone

Ship a narrow product:

Paste event text → parse → review → create Google Calendar event

Everything else is secondary.

Save as PDF