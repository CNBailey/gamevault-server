import { useEffect, useState } from 'react';
import { api, formatBytes } from '../api.js';

// On a game's page: queue it for the USB drive on the NAS (behind whatever is copying),
// with the space left once the queue is done, and cancel or take it off the queue.
export default function UsbCopy({ game }) {
  const [s, setS] = useState(null);
  const [drive, setDrive] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function load(d = drive) {
    try {
      const first = await api.usb(d || undefined);
      const usable = first.drives.filter((x) => x.writable && x.exfat !== 'no');
      const pick = d && first.drives.some((x) => x.id === d) ? d : usable[0]?.id || first.drives[0]?.id || '';
      setS(pick && pick !== d ? await api.usb(pick) : first);
      setDrive(pick);
    } catch (e) { setError(e.message); }
  }

  useEffect(() => { load(); }, [game.id]);

  const job = s?.jobs.find((j) => j.gameId === game.id && (j.state === 'queued' || j.state === 'copying'));
  useEffect(() => {
    if (!job) return undefined;
    const t = setInterval(() => load(), 2000);
    return () => clearInterval(t);
  }, [job?.id, drive]);

  if (!s || !s.drives.length) return null; // no USB drive on the NAS: nothing to offer

  const d = s.drives.find((x) => x.id === drive);
  const room = d ? d.free - d.reserved : 0;
  const onDrive = s.present.includes(game.id);
  const need = game.sizeBytes || 0;
  const active = s.jobs.filter((j) => j.state === 'queued' || j.state === 'copying');
  const place = job ? active.indexOf(job) : -1;

  async function act(fn) {
    setBusy(true);
    setError('');
    try {
      const r = await fn();
      if (r?.errors?.length) setError(r.errors[0].error);
      window.dispatchEvent(new Event('gv-usb'));
    } catch (e) { setError(e.message); }
    await load();
    setBusy(false);
  }

  let problem = '';
  if (d && d.exfat === 'no') problem = `The drive is ${d.fsName}: format it as exFAT in DSM first.`;
  else if (d && !d.writable) problem = 'The drive is read-only to GameVault.';
  else if (!onDrive && need > room) problem = `Won’t fit: needs ${formatBytes(need)}, ${formatBytes(Math.max(0, room))} left once the queue is copied.`;

  return (
    <div className="usb-copy">
      <span className="works-label">USB drive</span>
      {s.drives.length > 1 && (
        <select className="select usb-pick" value={drive} onChange={(e) => load(e.target.value)} aria-label="USB drive" disabled={busy}>
          {s.drives.map((x) => <option key={x.id} value={x.id}>{x.label} · {formatBytes(Math.max(0, x.free - x.reserved))} free</option>)}
        </select>
      )}
      {job ? (
        <>
          <span className="small">
            {job.state === 'copying'
              ? `Copying · ${job.total ? Math.floor((job.done / job.total) * 100) : 0}%`
              : `Waiting · ${place === 0 ? 'next' : `${place + 1}${['st', 'nd', 'rd'][place] || 'th'} in the queue`}`}
          </span>
          <button className="btn btn-sm btn-ghost" disabled={busy} onClick={() => act(() => api.usbCancel(job.id))}>
            {job.state === 'copying' ? 'Cancel copy' : 'Take off the queue'}
          </button>
        </>
      ) : onDrive ? (
        <span className="small">On {d?.label || 'the drive'} already</span>
      ) : (
        <button className="btn btn-sm" disabled={busy || !!problem || !d} onClick={() => act(() => api.usbCopy(drive, [game.id]))}>
          {active.length ? 'Add to the copy queue' : 'Copy to USB'} · {formatBytes(need)}
        </button>
      )}
      {!job && !onDrive && d && !problem && (
        <span className="muted small">{formatBytes(Math.max(0, room))} free once the queue is copied</span>
      )}
      {(problem || error) && <span className="error small">{error || problem}</span>}
      <a className="small" href="#/usb">Queue ›</a>
    </div>
  );
}
