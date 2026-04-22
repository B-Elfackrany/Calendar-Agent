import type { CreateRequest, NormalizedEvent } from "@calendar-agent/shared-types";
import type { GCalInsertInput } from "../google/calendar.js";

export interface BuildPayloadInput {
  candidate: NormalizedEvent;
  edits: CreateRequest["confirmedEdits"];
}

export function buildCalendarPayload(input: BuildPayloadInput): GCalInsertInput {
  const { candidate, edits } = input;
  const ex = candidate.extraction;

  const summary = edits.summary ?? ex.title;

  const location =
    edits.location ??
    [ex.location_name, ex.location_address].filter((x): x is string => Boolean(x)).join(", ");

  const description = edits.description ?? defaultDescription(candidate);

  const tz = candidate.resolved_timezone;

  const start =
    edits.start ??
    (candidate.resolved_start
      ? { dateTime: candidate.resolved_start, timeZone: tz }
      : null);
  const end =
    edits.end ??
    (candidate.resolved_end
      ? { dateTime: candidate.resolved_end, timeZone: tz }
      : null);

  if (!start || !end) {
    throw new Error("candidate has no resolved start/end and no override provided");
  }

  const payload: GCalInsertInput = {
    summary,
    start,
    end,
  };
  if (location) payload.location = location;
  if (description) payload.description = description;
  return payload;
}

function defaultDescription(candidate: NormalizedEvent): string {
  const ex = candidate.extraction;
  const parts: string[] = [];
  if (ex.description) parts.push(ex.description);
  if (ex.meeting_point) parts.push(`Meeting point: ${ex.meeting_point}`);
  if (ex.meeting_time_local && candidate.start_policy === "venue_start") {
    parts.push(`Meet-up time: ${ex.meeting_time_local}`);
  }
  if (ex.organizer) parts.push(`Organizer: ${ex.organizer}`);
  if (ex.signup_url) parts.push(`Sign up: ${ex.signup_url}`);
  if (ex.notes.length > 0) parts.push(...ex.notes);
  return parts.join("\n\n");
}
