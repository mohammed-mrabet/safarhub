/** Helpers for the rate & availability grid (dates are YYYY-MM-DD, Morocco local days). */

export const WEEKDAYS = [
  { n: 1, label: 'Lun' }, { n: 2, label: 'Mar' }, { n: 3, label: 'Mer' }, { n: 4, label: 'Jeu' },
  { n: 5, label: 'Ven' }, { n: 6, label: 'Sam' }, { n: 7, label: 'Dim' },
];

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** ISO weekday: 1 = Monday … 7 = Sunday. */
export function weekday(iso: string): number {
  const d = new Date(`${iso}T12:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

/** Occupancy level of a night, for colouring the grid. */
export function level(n: { allotment: number; sold: number; closed: boolean }): 'closed' | 'full' | 'high' | 'open' {
  if (n.closed) return 'closed';
  if (n.allotment === 0 || n.sold >= n.allotment) return 'full';
  return n.sold / n.allotment >= 0.7 ? 'high' : 'open';
}

/** Days of the period, padded so that the grid starts on a Monday. */
export function grid(from: string, days: number): (string | null)[] {
  const cells: (string | null)[] = Array(weekday(from) - 1).fill(null);
  for (let i = 0; i < days; i++) cells.push(addDays(from, i));
  return cells;
}
