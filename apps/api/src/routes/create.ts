import type { FastifyInstance } from "fastify";
import { CreateRequest, type CreateResponse } from "@calendar-agent/shared-types";
import { resolveSession, SESSION_COOKIE } from "../services/session/store.js";
import { getAuthorizedClient } from "../services/google/client.js";
import { insertEvent } from "../services/google/calendar.js";
import { getExtractedEvent, recordInsertion } from "../services/audit/store.js";
import { buildCalendarPayload } from "../services/gcal/payload.js";

const MANUAL_ACK_THRESHOLD = 0.7;

export async function createRoute(app: FastifyInstance) {
  app.post("/create-event", async (req, reply) => {
    const sid = req.cookies[SESSION_COOKIE];
    const userId = resolveSession(sid);
    if (!userId) {
      reply.code(401);
      return { error: "not_authenticated" };
    }

    const parsed = CreateRequest.safeParse(req.body);
    if (!parsed.success) {
      reply.code(400);
      return { error: "invalid_request", issues: parsed.error.issues };
    }
    const { candidateId, confirmedEdits } = parsed.data;

    const candidate = getExtractedEvent(candidateId);
    if (!candidate) {
      reply.code(404);
      return { error: "candidate_not_found_or_expired" };
    }

    if (candidate.blockers.length > 0) {
      reply.code(422);
      return { error: "candidate_has_blockers", blockers: candidate.blockers };
    }

    const edited = hasExplicitEdits(confirmedEdits);
    if (candidate.final_confidence < MANUAL_ACK_THRESHOLD && !edited) {
      reply.code(422);
      return {
        error: "manual_confirmation_required",
        message: "Low-confidence candidate requires confirmed edits before create.",
      };
    }

    let payload;
    try {
      payload = buildCalendarPayload({ candidate, edits: confirmedEdits });
    } catch (err) {
      reply.code(422);
      return {
        error: "payload_build_failed",
        message: err instanceof Error ? err.message : String(err),
      };
    }

    try {
      const auth = await getAuthorizedClient(userId);
      const result = await insertEvent(auth, payload);
      recordInsertion({
        extractedEventId: candidateId,
        googleEventId: result.googleEventId,
        calendarId: "primary",
        htmlLink: result.htmlLink,
      });
      const body: CreateResponse = {
        status: "created",
        googleEventId: result.googleEventId,
        htmlLink: result.htmlLink,
      };
      return body;
    } catch (err) {
      req.log.error({ err }, "calendar insert failed");
      reply.code(502);
      return {
        error: "calendar_insert_failed",
        message: err instanceof Error ? err.message : String(err),
      };
    }
  });
}

function hasExplicitEdits(edits: CreateRequest["confirmedEdits"]): boolean {
  return Boolean(
    edits.summary ??
      edits.location ??
      edits.description ??
      edits.start ??
      edits.end ??
      edits.startPolicy,
  );
}
