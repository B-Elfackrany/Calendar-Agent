import type { FastifyInstance } from "fastify";
import {
  ExtractRequest,
  type ExtractResponse,
} from "@calendar-agent/shared-types";
import { extractEvent, LlmExtractionError } from "../services/llm/extract.js";
import { normalize } from "../services/normalize/index.js";
import { recordExtraction, findRecentExtractionByRawText } from "../services/audit/store.js";
import { resolveSession, SESSION_COOKIE } from "../services/session/store.js";

const REVIEW_THRESHOLD = 0.9;

export async function extractRoute(app: FastifyInstance) {
  app.post("/extract-event", async (req, reply) => {
    const parsed = ExtractRequest.safeParse(req.body);
    if (!parsed.success) {
      reply.code(400);
      return { error: "invalid_request", issues: parsed.error.issues };
    }
    const input = parsed.data;
    const sid = req.cookies[SESSION_COOKIE];
    const userId = resolveSession(sid);

    const dup = findRecentExtractionByRawText(input.rawText, userId);
    if (dup) {
      const resp: ExtractResponse = {
        candidateId: dup.extractedEventId,
        candidate: dup.candidate,
        confidence: dup.candidate.final_confidence,
        requiresReview: dup.candidate.final_confidence < REVIEW_THRESHOLD,
        warnings: dup.candidate.warnings,
        blockers: dup.candidate.blockers,
      };
      return resp;
    }

    let extraction;
    try {
      extraction = await extractEvent({
        rawText: input.rawText,
        now: input.now,
        userTimezone: input.userTimezone,
        ...(input.pageTitle ? { pageTitle: input.pageTitle } : {}),
        ...(input.pageUrl ? { pageUrl: input.pageUrl } : {}),
      });
    } catch (err) {
      const isLlm = err instanceof LlmExtractionError;
      app.log.error({ err }, "extraction failed");
      reply.code(isLlm ? 502 : 500);
      return {
        error: isLlm ? "llm_extraction_failed" : "internal_error",
        message: err instanceof Error ? err.message : String(err),
      };
    }

    const candidate = normalize({
      extraction,
      userTimezone: input.userTimezone,
      now: input.now,
      rawText: input.rawText,
    });

    const { extractedEventId } = recordExtraction({
      userId,
      sourceType: input.pageUrl ? "selection" : "paste",
      rawText: input.rawText,
      pageTitle: input.pageTitle ?? null,
      pageUrl: input.pageUrl ?? null,
      extraction,
      normalized: candidate,
    });

    const resp: ExtractResponse = {
      candidateId: extractedEventId,
      candidate,
      confidence: candidate.final_confidence,
      requiresReview: candidate.final_confidence < REVIEW_THRESHOLD,
      warnings: candidate.warnings,
      blockers: candidate.blockers,
    };
    return resp;
  });
}
