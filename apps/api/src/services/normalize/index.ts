import { DateTime } from "luxon";
import type { Extraction, NormalizedEvent, StartPolicy } from "@calendar-agent/shared-types";
import { inferDurationMinutes } from "./categories.js";

export interface NormalizeInput {
  extraction: Extraction;
  userTimezone: string;
  now: string;
  rawText: string;
}

export function normalize(input: NormalizeInput): NormalizedEvent {
  const warnings: string[] = [];
  const blockers: string[] = [];

  const timezone = input.extraction.timezone ?? input.userTimezone;
  const timezoneInferred = !input.extraction.timezone;
  if (timezoneInferred) {
    warnings.push(`Timezone inferred as ${timezone} (not stated in text)`);
  }

  const winning = pickDate(input.extraction);
  if (!winning) {
    blockers.push("No resolvable date");
  }

  const startPolicy: StartPolicy = "venue_start";
  const startLocal = chooseStartLocal(input.extraction, startPolicy);
  if (!startLocal && !blockers.includes("No resolvable date")) {
    blockers.push("No start time");
  }

  let resolvedStart: string | null = null;
  let resolvedEnd: string | null = null;
  let endInferred = false;

  if (winning && startLocal) {
    const [h, m] = startLocal.split(":").map(Number) as [number, number];
    const startDt = DateTime.fromISO(winning.iso_date, { zone: timezone }).set({ hour: h, minute: m });
    if (!startDt.isValid) {
      blockers.push(`Invalid start datetime: ${startDt.invalidReason ?? "unknown"}`);
    } else {
      resolvedStart = startDt.toISO();

      if (input.extraction.end_time_local) {
        const [eh, em] = input.extraction.end_time_local.split(":").map(Number) as [number, number];
        let endDt = startDt.set({ hour: eh, minute: em });
        if (endDt <= startDt) endDt = endDt.plus({ days: 1 });
        resolvedEnd = endDt.toISO();
      } else {
        const haystack = [
          input.extraction.title,
          input.extraction.description,
          ...input.extraction.notes,
          input.rawText,
        ].join(" ");
        const { minutes, category } = inferDurationMinutes(haystack);
        resolvedEnd = startDt.plus({ minutes }).toISO();
        endInferred = true;
        warnings.push(`End time inferred (${category} default: ${minutes} min)`);
      }
    }
  }

  for (const a of input.extraction.ambiguities) warnings.push(a);

  if (input.extraction.date_candidates.length > 1) {
    const top = input.extraction.date_candidates[0]?.confidence ?? 0;
    const hasCloseSecond = input.extraction.date_candidates
      .slice(1)
      .some((c) => top - c.confidence < 0.2);
    if (hasCloseSecond) warnings.push("Multiple plausible dates; confirm the right one");
  }

  if (hasTbdMarkers(input.rawText)) {
    blockers.push("Text indicates the event is tentative or TBD");
  }

  const finalConfidence = computeConfidence({
    modelConfidence: input.extraction.confidence,
    blockers,
    extraction: input.extraction,
    timezoneInferred,
    endInferred,
  });

  return {
    extraction: input.extraction,
    resolved_start: resolvedStart,
    resolved_end: resolvedEnd,
    resolved_timezone: timezone,
    end_inferred: endInferred,
    timezone_inferred: timezoneInferred,
    start_policy: startPolicy,
    warnings,
    blockers,
    final_confidence: finalConfidence,
  };
}

function pickDate(e: Extraction) {
  if (e.date_candidates.length === 0) return null;
  return [...e.date_candidates].sort((a, b) => b.confidence - a.confidence)[0] ?? null;
}

function chooseStartLocal(e: Extraction, policy: StartPolicy): string | null {
  switch (policy) {
    case "venue_start":
      return e.start_time_local ?? e.meeting_time_local;
    case "meeting_time":
      return e.meeting_time_local ?? e.start_time_local;
    case "two_events":
      return e.start_time_local ?? e.meeting_time_local;
  }
}

function hasTbdMarkers(raw: string): boolean {
  return /\b(tbd|tba|to be (announced|determined|confirmed)|tentative|date tbc)\b/i.test(raw);
}

interface ConfidenceInput {
  modelConfidence: number;
  blockers: string[];
  extraction: Extraction;
  timezoneInferred: boolean;
  endInferred: boolean;
}

function computeConfidence(i: ConfidenceInput): number {
  let score = i.modelConfidence;
  if (i.blockers.includes("No resolvable date")) score -= 0.5;
  if (i.blockers.includes("No start time")) score -= 0.4;
  if (i.extraction.date_candidates.length > 1) {
    const top = i.extraction.date_candidates[0]?.confidence ?? 0;
    const closeSecond = i.extraction.date_candidates
      .slice(1)
      .some((c) => top - c.confidence < 0.2);
    if (closeSecond) score -= 0.25;
  }
  if (i.extraction.meeting_time_local && i.extraction.start_time_local) score -= 0.15;
  if (i.timezoneInferred) score -= 0.05;
  if (i.endInferred) score -= 0.05;
  return Math.max(0, Math.min(1, score));
}
