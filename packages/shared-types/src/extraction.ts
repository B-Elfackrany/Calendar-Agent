import { z } from "zod";

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export const DateCandidate = z.object({
  raw: z.string().min(1),
  iso_date: z.string().regex(ISO_DATE, "must be YYYY-MM-DD"),
  confidence: z.number().min(0).max(1),
});

export const ExtractionSchema = z.object({
  title: z.string().min(1),
  description: z.string(),
  date_candidates: z.array(DateCandidate),
  start_time_local: z.string().regex(HHMM).nullable(),
  end_time_local: z.string().regex(HHMM).nullable(),
  meeting_time_local: z.string().regex(HHMM).nullable(),
  timezone: z.string().nullable(),
  location_name: z.string().nullable(),
  location_address: z.string().nullable(),
  meeting_point: z.string().nullable(),
  signup_url: z.string().url().nullable(),
  organizer: z.string().nullable(),
  notes: z.array(z.string()),
  ambiguities: z.array(z.string()),
  confidence: z.number().min(0).max(1),
});

export type DateCandidate = z.infer<typeof DateCandidate>;
export type Extraction = z.infer<typeof ExtractionSchema>;

export const StartPolicy = z.enum(["venue_start", "meeting_time", "two_events"]);
export type StartPolicy = z.infer<typeof StartPolicy>;

export const NormalizedEvent = z.object({
  extraction: ExtractionSchema,
  resolved_start: z.string().datetime({ offset: true }).nullable(),
  resolved_end: z.string().datetime({ offset: true }).nullable(),
  resolved_timezone: z.string(),
  end_inferred: z.boolean(),
  timezone_inferred: z.boolean(),
  start_policy: StartPolicy,
  warnings: z.array(z.string()),
  blockers: z.array(z.string()),
  final_confidence: z.number().min(0).max(1),
});

export type NormalizedEvent = z.infer<typeof NormalizedEvent>;

export const ExtractRequest = z.object({
  rawText: z.string().min(1).max(20_000),
  pageTitle: z.string().optional(),
  pageUrl: z.string().url().optional(),
  userTimezone: z.string(),
  now: z.string().datetime({ offset: true }),
});
export type ExtractRequest = z.infer<typeof ExtractRequest>;

export const ExtractResponse = z.object({
  candidateId: z.string(),
  candidate: NormalizedEvent,
  confidence: z.number().min(0).max(1),
  requiresReview: z.boolean(),
  warnings: z.array(z.string()),
  blockers: z.array(z.string()),
});
export type ExtractResponse = z.infer<typeof ExtractResponse>;

export const CreateRequest = z.object({
  candidateId: z.string(),
  confirmedEdits: z
    .object({
      startPolicy: StartPolicy.optional(),
      summary: z.string().optional(),
      location: z.string().optional(),
      description: z.string().optional(),
      start: z
        .object({
          dateTime: z.string().datetime({ offset: true }),
          timeZone: z.string(),
        })
        .optional(),
      end: z
        .object({
          dateTime: z.string().datetime({ offset: true }),
          timeZone: z.string(),
        })
        .optional(),
    })
    .default({}),
});
export type CreateRequest = z.infer<typeof CreateRequest>;

export const CreateResponse = z.object({
  status: z.literal("created"),
  googleEventId: z.string(),
  htmlLink: z.string().url(),
});
export type CreateResponse = z.infer<typeof CreateResponse>;
