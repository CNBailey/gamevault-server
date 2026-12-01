import { useEffect, useState } from 'react';
import { api, formatBytes, timeAgo } from '../api.js';

// Who's connected, and what the server is sending right now. Refreshes every 2 seconds.
const speed = (b) => `${formatBytes(b)}/s`;

function who(c) {
  if (!c) return '';
  if (c.hidden) return c.kind === 'Web browser' ? 'A web browser (address hidden by Docker)' : 'Address hidden by Docker';
  const name = c.name && !/^\d+\.\d+\.\d+\.\d+$/.test(c.name) ? c.name.replace(/\.(local|lan|home)$/i, '') : null;
  return name ? `${name} (${c.ip})` : c.ip;
}

function since(iso) {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
}

export default function Activity() {
  const [a, setA] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    const load = () => api.activity().then((v) => { if (alive) { setA(v); setError(''); } }).catch((e) => alive && setError(e.message));
    load();
    const t = setInterval(load, 2000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  const total = a ? a.downloads.reduce((n, d) => n + d.speed, 0) : 0;
  return (
    <main className="container page">
      <div className="page-head">
        <div>
          <h1>Activity</h1>
          <p className="muted">Devices using GameVault in the last 15 minutes, and what's downloading now.</p>
        </div>
        {a && a.downloads.length > 0 && <p className="strong">Sending {speed(total)}</p>}
      </div>
      {error && <p className="error">{error}</p>}
      {!a && !error && <p className="muted">Loading…</p>}
      {a && (
        <div className="activity">
          <section className="card" aria-labelledby="h-dl">
            <h2 id="h-dl">Active downloads</h2>
            {a.downloads.length === 0 ? <p className="muted small">Nothing downloading right now.</p> : (
              <ul className="act-list">
                {a.downloads.map((d) => (
                  <li key={`${d.client.key}-${d.gameId}`} className="act-item">
                    <div className="act-main">
                      <a href={`#/game/${d.gameId}`} className="strong">{d.title}</a>
                      <span className="muted small">to {who(d.client)}{d.client.kind ? ` · ${d.client.kind}` : ''}</span>
                      <span className="muted small mono act-file" title={d.file}>{d.file}</span>
                    </div>
                    <div className="act-nums">
                      <span className="strong">{d.stalled ? 'Paused' : speed(d.speed)}</span>
                      <span className="muted small">{formatBytes(d.sent)} sent{d.gameBytes ? ` of ${formatBytes(d.gameBytes)}` : ''} · {since(d.startedAt)}</span>
                      <span className="muted small">{d.connections} connection{d.connections === 1 ? '' : 's'}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card" aria-labelledby="h-clients">
            <h2 id="h-clients">Connected devices</h2>
            {a.clients.length === 0 ? <p className="muted small">No devices in the last 15 minutes.</p> : (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Device</th><th>Type</th><th>Last seen</th><th>Requests</th><th>Downloading</th></tr></thead>
                  <tbody>
                    {a.clients.map((c) => (
                      <tr key={c.key}>
                        <td>{who(c)}</td>
                        <td>{c.kind}</td>
                        <td>{timeAgo(c.lastSeen)}</td>
                        <td>{c.requests}</td>
                        <td>{c.downloading ? `${c.downloading} game${c.downloading === 1 ? '' : 's'}` : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {a.recent.length > 0 && (
            <section className="card" aria-labelledby="h-recent">
              <h2 id="h-recent">Recently finished</h2>
              <ul className="act-list">
                {a.recent.map((r, i) => (
                  <li key={i} className="act-item">
                    <div className="act-main">
                      <a href={`#/game/${r.gameId}`}>{r.title}</a>
                      <span className="muted small">to {who(r.client)}</span>
                    </div>
                    <div className="act-nums">
                      <span className="small">{formatBytes(r.sent)}</span>
                      <span className="muted small">{timeAgo(r.endedAt)}</span>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </main>
  );
}
