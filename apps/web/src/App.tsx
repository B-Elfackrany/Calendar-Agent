import { useEffect, useState } from "react";
import type { ExtractResponse } from "@calendar-agent/shared-types";
import { createEvent, extractEvent, getMe, googleAuthUrl, type Me } from "./api.ts";
import { ReviewCard } from "./components/ReviewCard.tsx";

const SAMPLE_TEXT = `Michael screening at Le Grand Rex — Thursday, April 23rd.
Meet at NYU Paris Campus at 17:30; showtime is 18:15. Sign up: https://forms.gle/example`;

export function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [text, setText] = useState("");
  const [extracting, setExtracting] = useState(false);
  const [result, setResult] = useState<ExtractResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      try {
        const next = await getMe();
        if (!cancelled) setMe(next);
      } catch {
        if (!cancelled) setMe({ connected: false, email: null, timezone: null });
      }
    };
    tick();
    const id = setInterval(tick, 3000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  const effectiveTz = Intl.DateTimeFormat().resolvedOptions().timeZone;

  async function handleExtract() {
    setError(null);
    setResult(null);
    setExtracting(true);
    try {
      const resp = await extractEvent({
        rawText: text,
        userTimezone: effectiveTz,
        now: new Date().toISOString(),
      });
      setResult(resp);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setExtracting(false);
    }
  }

  return (
    <div className="page">
      <div className="header">
        <div>
          <h1>Calendar Agent</h1>
          <p className="sub">Paste text → review → create on Google Calendar.</p>
        </div>
        <ConnectionStatus me={me} />
      </div>

      <textarea
        value={text}
        placeholder={`Paste event text here…\n\nExample:\n${SAMPLE_TEXT}`}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="row">
        <button onClick={handleExtract} disabled={extracting || text.trim().length === 0}>
          {extracting ? "Extracting…" : "Extract event"}
        </button>
        <button className="secondary" onClick={() => setText(SAMPLE_TEXT)} type="button">
          Use sample
        </button>
        <span className="note">Timezone: {effectiveTz}</span>
      </div>

      {error && <div className="error">{error}</div>}

      {result && (
        <ReviewCard
          candidateId={result.candidateId}
          candidate={result.candidate}
          connected={me?.connected ?? false}
          onCreate={createEvent}
        />
      )}
    </div>
  );
}

function ConnectionStatus({ me }: { me: Me | null }) {
  if (!me) return <span className="note">Checking session…</span>;
  if (me.connected) {
    return (
      <div className="note">
        Connected as <strong>{me.email}</strong>
      </div>
    );
  }
  return (
    <a href={googleAuthUrl()}>
      <button type="button">Connect Google</button>
    </a>
  );
}
