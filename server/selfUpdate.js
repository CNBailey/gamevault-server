/*
 * "Update now" on the Settings page. GameVault can't replace its own container, so it
 * asks the updater container (Watchtower, in docker-compose.yml) through its HTTP API.
 * The updater pulls the newest image and restarts GameVault with it; if GameVault is
 * still running when the updater answers, there was nothing newer.
 *
 * GV_UPDATER_TOKEN must match the updater's WATCHTOWER_HTTP_API_TOKEN.
 * The newest published build is read from GitHub (the image workflow's last success on main).
 */
import { config } from './config.js';

const UPDATER = (process.env.GV_UPDATER_URL || 'http://updater:8080').replace(/\/$/, '');
const TOKEN = process.env.GV_UPDATER_TOKEN || '';
const IMAGE = process.env.GV_IMAGE || 'ghcr.io/cnbailey/gamevault-server';
const REPO = process.env.GV_SERVER_REPO || 'CNBailey/gamevault-server';
const GITHUB_API = process.env.GV_GITHUB_API || 'https://api.github.com';

// state: idle | updating | current (nothing newer) | error
const job = { state: 'idle', message: '', at: null };
const latest = { sha: null, at: null, checkedAt: 0, error: null };

// "main-<40 hex>" (set by the image build) -> the commit
export function runningSha(version = config.version) {
  const m = /([0-9a-f]{40})$/.exec(String(version || ''));
  return m ? m[1] : null;
}

async function checkLatest() {
  if (Date.now() - latest.checkedAt < 10 * 60 * 1000) return;
  latest.checkedAt = Date.now();
  try {
    const res = await fetch(`${GITHUB_API}/repos/${REPO}/actions/workflows/docker.yml/runs?branch=main&status=success&per_page=1`, {
      headers: { 'User-Agent': `GameVault/${config.version}`, Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(15000)
    });
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    const run = (await res.json()).workflow_runs?.[0];
    latest.sha = run?.head_sha || null;
    latest.at = run?.updated_at || null;
    latest.error = null;
  } catch (e) {
    latest.error = e.message;
  }
}

export async function updateStatus() {
  await checkLatest();
  const sha = runningSha();
  return {
    configured: !!TOKEN,
    version: config.version,
    runningSha: sha,
    latestSha: latest.sha,
    latestAt: latest.at,
    latestError: latest.error,
    // null when it can't tell (a dev build, or GitHub couldn't be asked)
    newer: sha && latest.sha ? sha !== latest.sha : null,
    state: job.state,
    message: job.message,
    at: job.at
  };
}

export function startUpdate() {
  if (!TOKEN) {
    return { ok: false, error: 'Updating from here is not set up: add the update lines to docker-compose.yml (see Settings).' };
  }
  if (job.state === 'updating') return { ok: true };
  Object.assign(job, { state: 'updating', message: 'Asking the updater for the newest version…', at: new Date().toISOString() });
  // Not awaited: when there is an update the updater stops this container mid-request.
  // Newer updaters only take POST (405 to GET); older ones only GET: try POST, then GET.
  const url = `${UPDATER}/v1/update?image=${encodeURIComponent(IMAGE)}`;
  const ask = (method) => fetch(url, { method, headers: { Authorization: `Bearer ${TOKEN}` }, signal: AbortSignal.timeout(15 * 60 * 1000) });
  ask('POST').then((res) => (res.status === 405 ? ask('GET') : res)).then(async (res) => {
    if (res.status === 401 || res.status === 403) {
      throw new Error("The updater turned down the password: GV_UPDATER_TOKEN and WATCHTOWER_HTTP_API_TOKEN don't match.");
    }
    if (!res.ok) throw new Error(`The updater answered ${res.status}.`);
    latest.checkedAt = 0;
    Object.assign(job, { state: 'current', message: 'GameVault is up to date: the updater found nothing newer.', at: new Date().toISOString() });
  }).catch((e) => {
    const unreachable = /fetch failed|ECONNREFUSED|ENOTFOUND|EAI_AGAIN/.test(`${e.message} ${e.cause?.code || ''}`);
    Object.assign(job, {
      state: 'error',
      message: unreachable
        ? "Can't reach the updater. Check that the updater's HTTP API lines are in docker-compose.yml and the project was built again."
        : e.name === 'TimeoutError' ? 'The updater took too long to answer.' : e.message,
      at: new Date().toISOString()
    });
  });
  return { ok: true };
}
