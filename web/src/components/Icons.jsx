import { useEffect, useState } from 'react';

const STAR = 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z';

export function StarIcon({ filled, size = 20, stroke = filled ? '#F5B841' : '#E8ECF1' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? '#F5B841' : 'none'} stroke={stroke} strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
      <path d={STAR} />
    </svg>
  );
}

/** GameVault mark: two game cases leaning together into a V. */
export function Logo({ size = 30 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <path d="M7 7 H20 L37 57 H25 Z" fill="#5B8CFF" stroke="#5B8CFF" strokeWidth="2" strokeLinejoin="round" />
      <path d="M57 7 H44 L27 57 H39 Z" fill="#A9C2FF" stroke="#10141A" strokeWidth="3" strokeLinejoin="round" />
    </svg>
  );
}

const paths = {
  search: <><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></>,
  refresh: <><path d="M21 12a9 9 0 1 1-2.6-6.4" /><path d="M21 4v5h-5" /></>,
  back: <path d="M15 18l-6-6 6-6" />,
  download: <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  copy: <><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h8" /></>
};

export function Icon({ name, size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name]}
    </svg>
  );
}

export function PlayIcon({ size = 16, color = 'currentColor' }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill={color} aria-hidden="true"><path d="M7 4l13 8-13 8z" /></svg>;
}

let badgeRequest = null;
function loadBadges() {
  if (!badgeRequest) badgeRequest = fetch('/api/v1/badges').then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  return badgeRequest;
}

/**
 * Badges sit on a dark chip. A dark logo on a transparent background (the usual black
 * PlayStation logo) would vanish there, so it's shown white; white or coloured images,
 * and images with their own background, are left as they are. Worked out once per image.
 */
const tones = new Map();
function badgeTone(src) {
  if (!tones.has(src)) {
    tones.set(src, new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const w = Math.min(img.naturalWidth || 1, 256);
          const h = Math.max(1, Math.round(w * (img.naturalHeight || 1) / (img.naturalWidth || 1)));
          const c = document.createElement('canvas');
          c.width = w;
          c.height = h;
          const g = c.getContext('2d');
          g.drawImage(img, 0, 0, w, h);
          const d = g.getImageData(0, 0, w, h).data;
          let ink = 0, light = 0;
          for (let i = 0; i < d.length; i += 4) {
            if (d[i + 3] < 40) continue;
            ink++;
            light += (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
          }
          const covered = ink / (d.length / 4);
          resolve(ink > 0 && covered < 0.85 && light / ink < 0.45 ? 'dark' : 'ok');
        } catch {
          resolve('ok');
        }
      };
      img.onerror = () => resolve('ok');
      img.src = src;
    }));
  }
  return tones.get(src);
}

/** Platform badge: your own image from /data/badges when present, else a text badge. */
// works: 'yes' | 'no' | null (not tested) draws a green / red / yellow ring round the badge;
// leave it out (undefined) for no ring, as for apps.
export function PlatformBadge({ platform, large, works }) {
  const ring = works === undefined ? '' : ` works-ring works-${works || 'untested'}`;
  const ringTitle = works === undefined ? undefined
    : works === 'yes' ? 'Works on your PS5' : works === 'no' ? "Doesn't work on your PS5" : 'Not tested on your PS5';
  const [images, setImages] = useState(null);
  const [tone, setTone] = useState('ok');
  useEffect(() => { let on = true; loadBadges().then((b) => on && setImages(b)); return () => { on = false; }; }, []);
  const src = images?.[platform];
  useEffect(() => {
    let on = true;
    if (src) badgeTone(src).then((t) => on && setTone(t));
    return () => { on = false; };
  }, [src]);
  if (src) {
    return (
      <span className={`badge-img${large ? ' badge-img-lg' : ''}${tone === 'dark' ? ' badge-img-light' : ''}${ring}`} title={ringTitle}>
        <img src={src} alt={platform} />
      </span>
    );
  }
  return <span className={`badge badge-${(platform || '').toLowerCase()}${large ? ' badge-lg' : ''}${ring}`} title={ringTitle}>{platform}</span>;
}
