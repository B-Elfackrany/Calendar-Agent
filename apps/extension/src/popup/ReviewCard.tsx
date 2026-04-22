// Duplicated from apps/web/src/components/ReviewCard.tsx.
// Promote to packages/review-ui the next time this file is edited.
import { useMemo, useState } from "react";
import type {
  CreateRequest,
  CreateResponse,
  NormalizedEvent,
  StartPolicy,
} from "@calendar-agent/shared-types";

export interface ReviewCardProps {
  candidateId: string;
  candidate: NormalizedEvent;
  connected: boolean;
  onCreate: (body: CreateRequest) => Promise<CreateResponse>;
}

type Gate = "create_ready" | "review" | "manual";

function gateFor(confidence: number, blockers: string[]): Gate {
  if (blockers.length > 0) return "manual";
  if (confidence >= 0.9) return "create_ready";
  if (confidence >= 0.7) return "review";
  return "manual";
}

function isoDateFromResolved(iso: string | null): string {
  if (!iso) return "";
  return iso.slice(0, 10);
}

function timeFromResolved(iso: string | null): string {
  if (!iso) return "";
  return iso.slice(11, 16);
}

function buildIsoLocal(date: string, time: string, offsetMinutes: number | null): string {
  const sign = offsetMinutes === null ? "Z" : offsetMinutes >= 0 ? "+" : "-";
  if (offsetMinutes === null) return `${date}T${time}:00Z`;
  const abs = Math.abs(offsetMinutes);
  const hh = String(Math.floor(abs / 60)).padStart(2, "0");
  const mm = String(abs % 60).padStart(2, "0");
  return `${date}T${time}:00${sign}${hh}:${mm}`;
}

function offsetFromIso(iso: string | null): number | null {
  if (!iso) return null;
  const m = /([+-])(\d{2}):(\d{2})$/.exec(iso);
  if (!m) return 0;
  const sign = m[1] === "+" ? 1 : -1;
  return sign * (Number(m[2]) * 60 + Number(m[3]));
}

export function ReviewCard({ candidateId, candidate, connected, onCreate }: ReviewCardProps) {
  const ex = candidate.extraction;

  const [summary, setSummary] = useState(ex.title);
  const [location, setLocation] = useState(
    [ex.location_name, ex.location_address].filter(Boolean).join(", "),
  );
  const [description, setDescription] = useState(() => buildInitialDescription(candidate));
  const [date, setDate] = useState(isoDateFromResolved(candidate.resolved_start));
  const [startTime, setStartTime] = useState(timeFromResolved(candidate.resolved_start));
  const [endTime, setEndTime] = useState(timeFromResolved(candidate.resolved_end));
  const [startPolicy, setStartPolicy] = useState<StartPolicy>(candidate.start_policy);
  const [manualAck, setManualAck] = useState(false);
  const [status, setStatus] = useState<
    | { kind: "idle" }
    | { kind: "submitting" }
    | { kind: "created"; result: CreateResponse }
    | { kind: "error"; message: string }
  >({ kind: "idle" });

  const gate = gateFor(candidate.final_confidence, candidate.blockers);
  const confidenceLevel: "green" | "amber" | "red" =
    gate === "create_ready" ? "green" : gate === "review" ? "amber" : "red";

  const canSubmit = useMemo(() => {
    if (!connected) return false;
    if (!date || !startTime) return false;
    if (candidate.blockers.length > 0) return false;
    if (gate === "manual" && !manualAck) return false;
    return status.kind === "idle" || status.kind === "error";
  }, [connected, date, startTime, candidate.blockers.length, gate, manualAck, status.kind]);

  async function handleCreate() {
    setStatus({ kind: "submitting" });
    try {
      const offset = offsetFromIso(candidate.resolved_start);
      const tz = candidate.resolved_timezone;
      const startIso = buildIsoLocal(date, startTime, offset);
      const endIso = endTime
        ? buildIsoLocal(date, endTime, offset)
        : buildIsoLocal(date, addMinutes(startTime, 60), offset);

      const body: CreateRequest = {
        candidateId,
        confirmedEdits: {
          startPolicy,
          summary,
          location,
          description,
          start: { dateTime: startIso, timeZone: tz },
          end: { dateTime: endIso, timeZone: tz },
        },
      };
      const result = await onCreate(body);
      setStatus({ kind: "created", result });
    } catch (err) {
      setStatus({ kind: "error", message: err instanceof Error ? err.message : String(err) });
    }
  }

  return (
    <div className="card">
      <div className="header">
        <h2>Review candidate</h2>
        <ConfidencePill level={confidenceLevel} confidence={candidate.final_confidence} gate={gate} />
      </div>

      {candidate.blockers.length > 0 && (
        <>
          <div className="note">Blockers — creation is disabled until resolved:</div>
          <ul className="blocker-list">
            {candidate.blockers.map((b, i) => (
              <li key={i}>{b}</li>
            ))}
          </ul>
        </>
      )}

      {candidate.warnings.length > 0 && (
        <>
          <div className="note">Warnings:</div>
          <ul className="warning-list">
            {candidate.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </>
      )}

      <div className="field">
        <label>Title</label>
        <input value={summary} onChange={(e) => setSummary(e.target.value)} />
      </div>

      <div className="grid2">
        <div className="field">
          <label>Date</label>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="field">
          <label>Timezone</label>
          <input value={candidate.resolved_timezone} readOnly />
        </div>
        <div className="field">
          <label>Start time</label>
          <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
        </div>
        <div className="field">
          <label>End time{candidate.end_inferred ? " (inferred)" : ""}</label>
          <input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
        </div>
      </div>

      {(ex.meeting_time_local || ex.start_time_local) && (
        <div className="field">
          <label>Start policy</label>
          <select
            value={startPolicy}
            onChange={(e) => setStartPolicy(e.target.value as StartPolicy)}
          >
            <option value="venue_start">Venue start (event-start time)</option>
            <option value="meeting_time">Meeting time (meet-up time)</option>
          </select>
          {ex.meeting_time_local && ex.start_time_local && (
            <div className="note">
              Text has both meet-up ({ex.meeting_time_local}) and venue start ({ex.start_time_local}).
            </div>
          )}
        </div>
      )}

      <div className="field">
        <label>Location</label>
        <input value={location} onChange={(e) => setLocation(e.target.value)} />
      </div>

      <div className="field">
        <label>Description</label>
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} />
      </div>

      {gate === "manual" && candidate.blockers.length === 0 && (
        <label className="row" style={{ marginTop: 8 }}>
          <input
            type="checkbox"
            checked={manualAck}
            onChange={(e) => setManualAck(e.target.checked)}
          />
          <span>I've checked this — confidence is low, please create anyway.</span>
        </label>
      )}

      <div className="row">
        <button onClick={handleCreate} disabled={!canSubmit}>
          {status.kind === "submitting" ? "Creating…" : "Create event"}
        </button>
        {!connected && <span className="note">Connect Google first to enable create.</span>}
      </div>

      {status.kind === "error" && <div className="error">{status.message}</div>}
      {status.kind === "created" && (
        <div className="success">
          Event created.{" "}
          <a className="link" href={status.result.htmlLink} target="_blank" rel="noreferrer">
            Open in Google Calendar ↗
          </a>
        </div>
      )}
    </div>
  );
}

function ConfidencePill({
  level,
  confidence,
  gate,
}: {
  level: "green" | "amber" | "red";
  confidence: number;
  gate: Gate;
}) {
  const label =
    gate === "create_ready"
      ? "Create-ready"
      : gate === "review"
        ? "Review required"
        : "Manual check";
  return (
    <span className={`pill ${level}`}>
      {label} · {(confidence * 100).toFixed(0)}%
    </span>
  );
}

function addMinutes(hhmm: string, minutes: number): string {
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  const total = (h * 60 + m + minutes + 24 * 60) % (24 * 60);
  const nh = String(Math.floor(total / 60)).padStart(2, "0");
  const nm = String(total % 60).padStart(2, "0");
  return `${nh}:${nm}`;
}

function buildInitialDescription(candidate: NormalizedEvent): string {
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
