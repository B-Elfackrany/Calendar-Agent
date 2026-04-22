import { GoogleGenAI, FunctionCallingConfigMode, Type } from "@google/genai";
import { zodToJsonSchema } from "zod-to-json-schema";
import { ExtractionSchema, type Extraction } from "@calendar-agent/shared-types";
import { env } from "../../env.js";
import { SYSTEM_PROMPT, buildUserMessage } from "./prompt.js";

const ai = new GoogleGenAI({ apiKey: env.API_KEY });

// --- Schema sanitizer (Zod → JSON Schema → Gemini-compatible) ---
//
// Gemini's function-calling parameters accept an OpenAPI-3 subset and reject
// keywords that JSON Schema permits but Gemini's typed schema doesn't model:
//   - `format: "uri"` (from z.string().url())  — Gemini only knows date-time / enum
//   - `$schema`, `additionalProperties`, `default` — silently rejected or noisy
// Type strings must be UPPER-CASE per Gemini's Type enum.

const ALLOWED_FORMATS = new Set(["enum", "date-time"]);
const ALLOWED_TYPES = new Set<string>([
  Type.STRING,
  Type.NUMBER,
  Type.INTEGER,
  Type.BOOLEAN,
  Type.ARRAY,
  Type.OBJECT,
]);

function walk(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(walk);
  if (!node || typeof node !== "object") return node;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    if (k === "$schema" || k === "additionalProperties" || k === "default") continue;
    if (k === "format") {
      if (typeof v === "string" && ALLOWED_FORMATS.has(v)) out[k] = v;
      continue;
    }
    if (k === "type" && typeof v === "string") {
      const upper = v.toUpperCase();
      out[k] = ALLOWED_TYPES.has(upper) ? upper : upper;
      continue;
    }
    out[k] = walk(v);
  }
  return out;
}

function sanitizeForGemini(node: unknown): Record<string, unknown> {
  return walk(node) as Record<string, unknown>;
}

const rawSchema = zodToJsonSchema(ExtractionSchema, {
  name: "record_event",
  $refStrategy: "none",
  target: "openApi3",
}) as { definitions?: Record<string, Record<string, unknown>> } & Record<string, unknown>;

const baseParams = (rawSchema.definitions?.record_event ?? rawSchema) as Record<string, unknown>;
const TOOL_PARAMETERS = sanitizeForGemini(baseParams);

const RECORD_EVENT_DECL = {
  name: "record_event",
  description: "Record the extracted event fields.",
  parameters: TOOL_PARAMETERS,
} as const;

const NULLABLE_STRING_FIELDS = [
  "start_time_local",
  "end_time_local",
  "meeting_time_local",
  "timezone",
  "location_name",
  "location_address",
  "meeting_point",
  "signup_url",
  "organizer",
] as const;

// Gemini often emits "" for absent nullable strings despite `nullable: true`,
// which then fails regex/url validation. Coerce those to null before parsing.
function coerceEmptyStringsToNull(args: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...args };
  for (const field of NULLABLE_STRING_FIELDS) {
    if (out[field] === "") out[field] = null;
  }
  return out;
}

export class LlmExtractionError extends Error {
  public readonly reason?: unknown;
  constructor(message: string, reason?: unknown) {
    super(message);
    this.name = "LlmExtractionError";
    this.reason = reason;
  }
}

export interface ExtractInput {
  rawText: string;
  now: string;
  userTimezone: string;
  pageTitle?: string;
  pageUrl?: string;
}

export async function extractEvent(input: ExtractInput): Promise<Extraction> {
  const userMessage = buildUserMessage(input);

  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const resp = await ai.models.generateContent({
        model: env.LLM_MODEL,
        contents: [{ role: "user", parts: [{ text: userMessage }] }],
        config: {
          systemInstruction: SYSTEM_PROMPT,
          temperature: 0,
          tools: [{ functionDeclarations: [RECORD_EVENT_DECL] }],
          toolConfig: {
            functionCallingConfig: {
              mode: FunctionCallingConfigMode.ANY,
              allowedFunctionNames: ["record_event"],
            },
          },
        },
      });

      const fc = resp.functionCalls?.[0];
      if (!fc || fc.name !== "record_event" || !fc.args) {
        throw new LlmExtractionError(
          `model did not call record_event (finish_reason=${resp.candidates?.[0]?.finishReason ?? "?"})`,
        );
      }

      const coerced = coerceEmptyStringsToNull(fc.args as Record<string, unknown>);
      const validated = ExtractionSchema.safeParse(coerced);
      if (!validated.success) {
        throw new LlmExtractionError(
          `tool arguments failed schema validation: ${validated.error.message}`,
          validated.error,
        );
      }
      return validated.data;
    } catch (err) {
      lastErr = err;
      if (attempt === 0 && isRetryable(err)) continue;
      break;
    }
  }
  throw lastErr instanceof LlmExtractionError
    ? lastErr
    : new LlmExtractionError("extraction failed", lastErr);
}

function isRetryable(err: unknown): boolean {
  if (err instanceof LlmExtractionError) return true;
  const status = (err as { status?: number } | null)?.status;
  return status === undefined || status >= 500 || status === 429;
}
