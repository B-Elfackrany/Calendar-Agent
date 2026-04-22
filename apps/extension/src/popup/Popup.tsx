import { useEffect, useState } from "react";
import type { ExtractResponse } from "@calendar-agent/shared-types";
import { createEvent, extractEvent, getMe, googleAuthUrl, type Me } from "./api.ts";
import { ReviewCard } from "./ReviewCard.tsx";

interface Pending {
  text: string;
  pageTitle?: string;
  pageUrl?: string;
}

const PENDING_KEY = "ca_pending";

export function Popup() {
  const [me, setMe] = useState<Me | null>(null);
  const [text, setText] = useState("");
  const [extracting, setExtracting] = useState(false);
  const [result, setResult] = useState<ExtractResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pageTitle, setPageTitle] = useState<string | undefined>(undefined);
  const [pageUrl, setPageUrl] = useState<string | undefined>(undefined);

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

  // M6: prefill from context-menu selection (chrome.storage.session) or clipboard.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const stored = await chrome.storage.session.get(PENDING_KEY);
        const pending = stored[PENDING_KEY] as Pending | undefined;
        if (pending?.text) {
          if (cancelled) return;
          setText(pending.text);
          setPageTitle(pending.pageTitle);
          setPageUrl(pending.pageUrl);
          await chrome.storage.session.remove(PENDING_KEY);
          return;
        }
      } catch {
        // chrome.storage may be unavailable in non-extension contexts; ignore.
      }
      try {
        const clip = await navigator.clipboard.readText();
        if (cancelled) return;
        if (clip && clip.trim().length > 8 && clip.trim().length < 8000) {
          setText(clip.trim());
        }
      } catch {
        // Clipboard read can fail without user gesture; ignore silently.
      }
    })();
    return () => {
      cancelled = true;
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
        ...(pageTitle ? { pageTitle } : {}),
        ...(pageUrl ? { pageUrl } : {}),
      });
      setResult(resp);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setExtracting(false);
    }
  }

  function handleConnectGoogle() {
    chrome.tabs.create({ url: googleAuthUrl() });
  }

  return (
    <div className="popup">
      <div className="header">
        <div>
          <h1>Calendar Agent</h1>
        </div>
        <ConnectionStatus me={me} onConnect={handleConnectGoogle} />
      </div>

      <textarea
        value={text}
        placeholder="Paste event text here…"
        onChange={(e) => setText(e.target.value)}
      />
      <div className="row">
        <button onClick={handleExtract} disabled={extracting || text.trim().length === 0}>
          {extracting ? "Extracting…" : "Extract event"}
        </button>
        <span className="note">{effectiveTz}</span>
      </div>

      {pageTitle && (
        <div className="muted" title={pageUrl ?? ""}>
          From: {pageTitle}
        </div>
      )}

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

function ConnectionStatus({ me, onConnect }: { me: Me | null; onConnect: () => void }) {
  if (!me) return <span className="note">Checking…</span>;
  if (me.connected) {
    return (
      <div className="note">
        <strong>{me.email}</strong>
      </div>
    );
  }
  return (
    <button type="button" onClick={onConnect}>
      Connect Google
    </button>
  );
}
