/*
 * Who's using GameVault, and what's downloading: kept in memory, from the requests the
 * server sees. A PS5 download arrives as several range requests at once; they're grouped
 * by console and game.
 */
import dns from 'node:dns/promises';

const CLIENT_WINDOW_MS = 15 * 60 * 1000; // "connected": seen in the last 15 minutes
const IDLE_MS = 20 * 1000;               // a download with no data for 20 s has finished (or paused)
const RECENT = 10;

const clients = new Map();   // ip -> { ip, kind, agent, name, firstSeen, lastSeen, requests }
const transfers = new Map(); // `${ip}|${gameId}` -> transfer
const recent = [];           // finished transfers, newest first

function kindOf(agent = '') {
  if (/GameVault-PS5-App/i.test(agent)) return 'PS5 app';
  if (/GameVault-PS5/i.test(agent)) return 'PS5';
  if (/GameVault/i.test(agent)) return 'GameVault';
  if (/Mozilla|Chrome|Safari|Firefox/i.test(agent)) return 'Web browser';
  return 'Other';
}

function clientIp(req) {
  return String(req.ip || req.socket?.remoteAddress || '').replace(/^::ffff:/, '');
}

function lookupName(c) {
  if (c.nameLooked) return;
  c.nameLooked = true;
  dns.reverse(c.ip).then((names) => { if (names?.[0]) c.name = names[0].replace(/\.$/, ''); }).catch(() => {});
}

// Every API request: remember the device.
export function seen(req) {
  const ip = clientIp(req);
  if (!ip) return;
  const agent = String(req.headers['user-agent'] || '');
  const now = Date.now();
  let c = clients.get(ip);
  if (!c) {
    c = { ip, firstSeen: now, requests: 0, name: null };
    clients.set(ip, c);
    lookupName(c);
  }
  // A PS5 sends both the service's and the app's requests: the service is the more telling
  const kind = kindOf(agent);
  if (!c.kind || c.kind === 'Other' || (c.kind === 'PS5 app' && kind === 'PS5') || (c.kind === 'Web browser' && kind.startsWith('PS5'))) {
    c.kind = kind;
    c.agent = agent;
  }
  c.lastSeen = now;
  c.requests += 1;
}

// A file of a game is being sent: count its bytes as they go out.
export function track(req, stream, { gameId, title, file, gameBytes }) {
  const ip = clientIp(req);
  const key = `${ip}|${gameId}`;
  const now = Date.now();
  let t = transfers.get(key);
  if (!t || now - t.lastAt > IDLE_MS) {
    if (t) finish(key, t);
    t = { ip, gameId, title, gameBytes: gameBytes || 0, file, sent: 0, startedAt: now, lastAt: now, open: 0, speed: 0, window: [] };
    transfers.set(key, t);
  }
  t.file = file;
  t.open += 1;
  stream.on('data', (chunk) => {
    const at = Date.now();
    t.sent += chunk.length;
    t.lastAt = at;
    t.window.push([at, chunk.length]);
  });
  stream.on('close', () => { t.open = Math.max(0, t.open - 1); });
}

function finish(key, t) {
  transfers.delete(key);
  if (t.sent < 1024 * 1024) return; // a quick look, not a download
  recent.unshift({ ip: t.ip, gameId: t.gameId, title: t.title, sent: t.sent, startedAt: t.startedAt, endedAt: t.lastAt });
  recent.length = Math.min(recent.length, RECENT);
}

function speedOf(t, now) {
  // bytes in the last 5 seconds
  t.window = t.window.filter(([at]) => now - at < 5000);
  return t.window.reduce((n, [, b]) => n + b, 0) / 5;
}

function clientLabel(ip) {
  const c = clients.get(ip);
  return { ip, name: c?.name || null, kind: c?.kind || null };
}

export function activity() {
  const now = Date.now();
  for (const [key, t] of transfers) if (!t.open && now - t.lastAt > IDLE_MS) finish(key, t);
  for (const [ip, c] of clients) if (now - c.lastSeen > CLIENT_WINDOW_MS) clients.delete(ip);
  const active = [...transfers.values()].map((t) => ({
    client: clientLabel(t.ip),
    gameId: t.gameId,
    title: t.title,
    file: t.file,
    sent: t.sent,
    gameBytes: t.gameBytes,
    speed: speedOf(t, now),
    connections: t.open,
    startedAt: new Date(t.startedAt).toISOString(),
    stalled: now - t.lastAt > 5000
  }));
  return {
    clients: [...clients.values()]
      .sort((a, b) => b.lastSeen - a.lastSeen)
      .map((c) => ({
        ip: c.ip,
        name: c.name,
        kind: c.kind,
        lastSeen: new Date(c.lastSeen).toISOString(),
        firstSeen: new Date(c.firstSeen).toISOString(),
        requests: c.requests,
        downloading: active.filter((t) => t.client.ip === c.ip).length
      })),
    downloads: active,
    recent: recent.map((r) => ({ ...r, client: clientLabel(r.ip), startedAt: new Date(r.startedAt).toISOString(), endedAt: new Date(r.endedAt).toISOString() }))
  };
}

// tests
export function _reset() { clients.clear(); transfers.clear(); recent.length = 0; }
