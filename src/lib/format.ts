/** `m:ss` under an hour, `h:mm:ss` from an hour on (like the web's card). */
export function formatDuration(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const ss = String(Math.floor(sec % 60)).padStart(2, '0');
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${ss}`;
  return `${String(m).padStart(2, '0')}:${ss}`;
}

const UNITS: [string, number][] = [
  ['year', 365 * 24 * 3600],
  ['month', 30 * 24 * 3600],
  ['week', 7 * 24 * 3600],
  ['day', 24 * 3600],
  ['hour', 3600],
  ['minute', 60],
];

/**
 * "5 minutes ago", "yesterday", "in 2 hours", "just now". Written by hand rather than with
 * `Intl.RelativeTimeFormat`, which Hermes does not ship on every platform.
 */
export function relativeDate(iso: string, now = Date.now()): string {
  const diffSec = Math.round((new Date(iso).getTime() - now) / 1000);
  for (const [unit, size] of UNITS) {
    if (Math.abs(diffSec) < size) continue;
    // Whole elapsed units: 59.5 minutes is "59 minutes", never "60 minutes".
    const n = Math.floor(Math.abs(diffSec) / size);
    if (n === 1 && unit === 'day') return diffSec < 0 ? 'yesterday' : 'tomorrow';
    const label = n === 1 ? `1 ${unit}` : `${n} ${unit}s`;
    return diffSec < 0 ? `${label} ago` : `in ${label}`;
  }
  return 'just now';
}
