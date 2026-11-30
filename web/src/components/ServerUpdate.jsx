import { useEffect, useRef, useState } from 'react';
import { api, timeAgo } from '../api.js';

const short = (sha) => (sha ? sha.slice(0, 7) : '—');

// Settings card: which build is running, whether a newer one is published, and "Update now"
// (the updater container pulls it and restarts GameVault; the page reloads once it's back).
export default function ServerUpdate() {
  const [s, setS] = useState(null);
  const [error, setError] = useState('');
  const [waiting, setWaiting] = useState(false);
  const started = useRef(null);

  useEffect(() => { api.serverUpdate().then(setS).catch((e) => setError(e.message)); }, []);

  useEffect(() => {
    if (!waiting) return undefined;
    const t = setInterval(async () => {
      try {
        const now = await api.serverUpdate();
        if (now.version !== started.current) { window.location.reload(); return; }
        setS(now);
        if (now.state !== 'updating') setWaiting(false);
      } catch { /* restarting: keep waiting */ }
      if (Date.now() - started.at > 10 * 60 * 1000) { setWaiting(false); setError('GameVault did not come back within 10 minutes. Check Container Manager.'); }
    }, 3000);
    return () => clearInterval(t);
  }, [waiting]);

  async function update() {
    setError('');
    try {
      const now = await api.startServerUpdate();
      started.current = now.version;
      started.at = Date.now();
      setS(now);
      setWaiting(true);
    } catch (e) { setError(e.message); }
  }

  const busy = waiting || s?.state === 'updating';
  return (
    <section className="card" aria-labelledby="h-update">
      <h2 id="h-update">Update GameVault</h2>
      {!s && !error && <p className="muted small">Checking…</p>}
      {s && (
        <dl className="dl">
          <dt>Running</dt><dd className="mono small">{s.runningSha ? short(s.runningSha) : s.version}</dd>
          <dt>Newest</dt>
          <dd className="mono small">
            {s.latestSha ? short(s.latestSha) : '—'}
            {s.latestAt && <span className="muted"> · {timeAgo(s.latestAt)}</span>}
          </dd>
        </dl>
      )}
      {s?.newer === true && !busy && <p className="small strong">A newer version is available.</p>}
      {s?.newer === false && !busy && s.state !== 'current' && <p className="muted small">You have the newest version.</p>}
      {s?.latestError && <p className="muted small">Couldn't ask GitHub for the newest version: {s.latestError}</p>}
      {s?.configured ? (
        <>
          <button className="btn btn-primary" onClick={update} disabled={busy}>{busy ? 'Updating…' : 'Update now'}</button>
          {busy && <p className="small" role="status">GameVault restarts with the new version; this page reloads when it’s back (usually under a minute).</p>}
          {!busy && s.state === 'current' && (
            <p className="small" role="status">{s.newer
              ? 'The updater found nothing to install yet. The newest build may still be publishing: try again in a few minutes.'
              : s.message}</p>
          )}
          {!busy && s.state === 'error' && <p className="error small" role="status">{s.message}</p>}
        </>
      ) : s && (
        <div className="small">
          <p className="muted">To update from here, add these lines to the project’s YAML in Container Manager, then Build the project once. Use the same made-up password in both places.</p>
          <pre className="code">{`  gamevault:
    environment:
      GV_UPDATER_TOKEN: "pick-a-long-password"

  updater:
    environment:
      WATCHTOWER_HTTP_API_UPDATE: "true"
      WATCHTOWER_HTTP_API_TOKEN: "pick-a-long-password"
      WATCHTOWER_HTTP_API_PERIODIC_POLLS: "true"`}</pre>
        </div>
      )}
      {error && <p className="error small" role="status">{error}</p>}
    </section>
  );
}
