import { google } from "googleapis";
import type { OAuth2Client } from "google-auth-library";

export interface GCalInsertInput {
  summary: string;
  location?: string;
  description?: string;
  start: { dateTime: string; timeZone: string };
  end: { dateTime: string; timeZone: string };
}

export interface GCalInsertResult {
  googleEventId: string;
  htmlLink: string;
}

export async function insertEvent(
  auth: OAuth2Client,
  input: GCalInsertInput,
): Promise<GCalInsertResult> {
  const calendar = google.calendar({ version: "v3", auth });
  const res = await calendar.events.insert({
    calendarId: "primary",
    requestBody: input,
  });
  const id = res.data.id;
  const link = res.data.htmlLink;
  if (!id || !link) {
    throw new Error("calendar insert returned without id or htmlLink");
  }
  return { googleEventId: id, htmlLink: link };
}
