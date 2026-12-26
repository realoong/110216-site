const MONTHS = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'];

/** 2026-12-22 → 2026.12.22 */
export function formatDate(date: Date): string {
  return `${date.getUTCFullYear()}.${MONTHS[date.getUTCMonth()]}.${String(date.getUTCDate()).padStart(2, '0')}`;
}

/** 2026-12-22 → 2026-12-22（机器可读） */
export function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** 2026 · 12 月 */
export function monthLabel(date: Date): string {
  return `${date.getUTCFullYear()} · ${MONTHS[date.getUTCMonth()]} 月`;
}

/** 12.22 */
export function shortDate(date: Date): string {
  return `${MONTHS[date.getUTCMonth()]}.${String(date.getUTCDate()).padStart(2, '0')}`;
}

export function groupByMonth<T extends { date: Date }>(items: T[]): { key: string; label: string; items: T[] }[] {
  const groups = new Map<string, { key: string; label: string; items: T[] }>();
  for (const item of items) {
    const key = `${item.date.getUTCFullYear()}-${MONTHS[item.date.getUTCMonth()]}`;
    if (!groups.has(key)) groups.set(key, { key, label: monthLabel(item.date), items: [] });
    groups.get(key)!.items.push(item);
  }
  return [...groups.values()];
}
