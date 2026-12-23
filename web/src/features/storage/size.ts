// Pure helpers for the storage line and its pop-out (DECISIONS D103).

/** "under 1 kB", "84 kB", "3.4 MB", "1.2 GB" (1 MB is 1,000,000 bytes, as Cloudflare counts). */
export function fmtSize(bytes: number): string {
  if (bytes < 1000) return bytes > 0 ? 'under 1 kB' : '0 kB';
  let value = bytes;
  let unit = 0;
  const units = ['bytes', 'kB', 'MB', 'GB'];
  // 999.6 kB would round to "1000 kB".
  while (value >= 999.5 && unit < units.length - 1) {
    value /= 1000;
    unit++;
  }
  return `${unit > 1 && value < 99.95 ? Number(value.toFixed(1)) : Math.round(value)} ${units[unit]}`;
}

/** "37%", "0.7%", "under 0.1%". */
export function fmtShare(part: number, whole: number): string {
  if (!whole || !part) return '0%';
  const p = (part / whole) * 100;
  return p < 0.1 ? 'under 0.1%' : p < 0.95 ? `${p.toFixed(1)}%` : `${Math.round(p)}%`;
}

export interface KindSize {
  id: string;
  label: string;
  hint?: string;
  bytes: number;
}

/** The kinds of several profiles added together, biggest first. */
export function addKinds(lists: KindSize[][]): KindSize[] {
  const sums = new Map<string, KindSize>();
  for (const k of lists.flat()) sums.set(k.id, { ...k, bytes: k.bytes + (sums.get(k.id)?.bytes ?? 0) });
  return [...sums.values()].sort((a, b) => b.bytes - a.bytes);
}
