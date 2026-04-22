import { nanoid } from "nanoid";
import type { Extraction, NormalizedEvent } from "@calendar-agent/shared-types";
import { db } from "../../db/sqlite.js";

export type SourceType = "paste" | "selection" | "gmail" | "page";

export interface RecordExtractionInput {
  userId: string | null;
  sourceType: SourceType;
  rawText: string;
  pageTitle?: string | null;
  pageUrl?: string | null;
  extraction: Extraction;
  normalized: NormalizedEvent;
}

export interface RecordExtractionResult {
  rawMessageId: string;
  extractedEventId: string;
}

export function recordExtraction(input: RecordExtractionInput): RecordExtractionResult {
  const conn = db();
  const now = Date.now();
  const rawId = `raw_${nanoid(12)}`;
  const evtId = `evt_${nanoid(12)}`;

  const insertRaw = conn.prepare(
    `INSERT INTO raw_messages (id, user_id, source_type, raw_text, page_title, page_url, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  const insertEvt = conn.prepare(
    `INSERT INTO extracted_events (id, raw_message_id, extracted_json, normalized_json, final_confidence, status, created_at)
     VALUES (?, ?, ?, ?, ?, 'pending_review', ?)`,
  );

  conn.transaction(() => {
    insertRaw.run(
      rawId,
      input.userId,
      input.sourceType,
      input.rawText,
      input.pageTitle ?? null,
      input.pageUrl ?? null,
      now,
    );
    insertEvt.run(
      evtId,
      rawId,
      JSON.stringify(input.extraction),
      JSON.stringify(input.normalized),
      input.normalized.final_confidence,
      now,
    );
  })();

  return { rawMessageId: rawId, extractedEventId: evtId };
}

export interface RecentExtraction {
  extractedEventId: string;
  candidate: NormalizedEvent;
}

const DEDUPE_WINDOW_MS = 10 * 60 * 1000;

export function findRecentExtractionByRawText(
  rawText: string,
  userId: string | null,
): RecentExtraction | null {
  const since = Date.now() - DEDUPE_WINDOW_MS;
  const row = db()
    .prepare<
      [string, number, string | null, string | null],
      { id: string; normalized_json: string }
    >(
      `SELECT e.id AS id, e.normalized_json AS normalized_json
         FROM extracted_events e
         JOIN raw_messages r ON r.id = e.raw_message_id
        WHERE r.raw_text = ?
          AND r.created_at >= ?
          AND (r.user_id IS ? OR r.user_id = ?)
        ORDER BY e.created_at DESC
        LIMIT 1`,
    )
    .get(rawText, since, userId, userId);
  if (!row) return null;
  return {
    extractedEventId: row.id,
    candidate: JSON.parse(row.normalized_json) as NormalizedEvent,
  };
}

export function getExtractedEvent(id: string): NormalizedEvent | null {
  const row = db()
    .prepare<[string], { normalized_json: string }>(
      `SELECT normalized_json FROM extracted_events WHERE id = ?`,
    )
    .get(id);
  if (!row) return null;
  return JSON.parse(row.normalized_json) as NormalizedEvent;
}

export interface RecordInsertionInput {
  extractedEventId: string;
  googleEventId: string;
  calendarId: string;
  htmlLink: string;
}

export function recordInsertion(input: RecordInsertionInput) {
  const conn = db();
  const now = Date.now();
  conn.transaction(() => {
    conn
      .prepare(
        `INSERT INTO calendar_insertions
           (id, extracted_event_id, google_event_id, calendar_id, html_link, inserted_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(`ins_${nanoid(12)}`, input.extractedEventId, input.googleEventId, input.calendarId, input.htmlLink, now);
    conn
      .prepare(`UPDATE extracted_events SET status = 'inserted' WHERE id = ?`)
      .run(input.extractedEventId);
  })();
}
