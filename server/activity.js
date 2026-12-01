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

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
// Docker's own networks (the bridge's gateway stands in for every device)
const dockerish = (ip) => /^172\.(1[6-9]|2\d|3[01])\./.test(ip);

// Who's asking: the PS5 says its own address (X-GameVault-Device), since Docker hides it.
// Others behind Docker's gateway are told apart by type, and marked as hidden.
function clientOf(req) {
  const seenIp = String(req.ip || req.socket?.remoteAddress || '').replace(/^::ffff:/, '');
  const told = String(req.headers['x-gamevault-device'] || '').trim();
  const kind = kindOf(String(req.headers['user-agent'] || ''));
  if (IPV4.test(told)) return { key: told, ip: told, hidden: false, kind };
  if (dockerish(seenIp)) {
    const group = kind.startsWith('PS5') ? 'PS5' : kind;
    return { key: `${seenIp}|${group}`, ip: seenIp, hidden: true, kind };
  }
  return { key: seenIp, ip: seenIp, hidden: false, kind };
}

function lookupName(c) {
  if (c.nameLooked) return;
  c.nameLooked = true;
  dns.reverse(c.ip).then((names) => { if (names?.[0]) c.name = names[0].replace(/\.$/, ''); }).catch(() => {});
}

// Every API request: remember the device.
export function seen(req) {
  const who = clientOf(req);
  if (!who.ip) return;
  const agent = String(req.headers['user-agent'] || '');
  const now = Date.now();
  let c = clients.get(who.key);
  if (!c) {
    c = { key: who.key, ip: who.ip, hidden: who.hidden, firstSeen: now, requests: 0, name: null };
    clients.set(who.key, c);
    if (!who.hidden) lookupName(c);
  }
  // A PS5 sends both the service's and the app's requests: the service is the more telling
  const kind = who.kind;
  if (!c.kind || c.kind === 'Other' || (c.kind === 'PS5 app' && kind === 'PS5') || (c.kind === 'Web browser' && kind.startsWith('PS5'))) {
    c.kind = kind;
    c.agent = agent;
  }
  c.lastSeen = now;
  c.requests += 1;
}

// A file of a game is being sent: count its bytes as they go out.
export function track(req, stream, { gameId, title, file, gameBytes }) {
  const who = clientOf(req);
  const ip = who.key;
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

function clientLabel(key) {
  const c = clients.get(key);
  return { key, ip: c?.ip || String(key).split('|')[0], hidden: !!c?.hidden, name: c?.name || null, kind: c?.kind || null };
}

export function activity() {
  const now = Date.now();
  for (const [key, t] of transfers) if (!t.open && now - t.lastAt > IDLE_MS) finish(key, t);
  for (const [key, c] of clients) if (now - c.lastSeen > CLIENT_WINDOW_MS) clients.delete(key);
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
        key: c.key,
        ip: c.ip,
        hidden: c.hidden,
        name: c.name,
        kind: c.kind,
        lastSeen: new Date(c.lastSeen).toISOString(),
        firstSeen: new Date(c.firstSeen).toISOString(),
        requests: c.requests,
        downloading: active.filter((t) => t.client.key === c.key).length
      })),
    downloads: active,
    recent: recent.map((r) => ({ ...r, client: clientLabel(r.ip), startedAt: new Date(r.startedAt).toISOString(), endedAt: new Date(r.endedAt).toISOString() }))
  };
}

// tests
export function _reset() { clients.clear(); transfers.clear(); recent.length = 0; }
