import { format, parseISO, startOfWeek } from 'date-fns';
import { WorkmapEntry } from './types';
import { MAX_LU_PER_DAY, MAX_LU_PER_WEEK, MINUTES_PER_LU } from './calculator';

export const weekOf = (day: string) => format(startOfWeek(parseISO(day), { weekStartsOn: 1 }), 'yyyy-MM-dd');

export const exceedsLoadCap = (lu: number, cap: number) => (lu - cap) * MINUTES_PER_LU > 1e-9;

export const makeOverload = (
  entries: readonly WorkmapEntry[],
  minutesForEntry: (entry: WorkmapEntry) => number = entry => entry.minutes,
) => {
  const minutesByDate: Record<string, number> = {};
  const minutesByWeek: Record<string, number> = {};

  for (const entry of entries) {
    minutesByDate[entry.date] = (minutesByDate[entry.date] ?? 0) + minutesForEntry(entry);
  }

  for (const [day, minutes] of Object.entries(minutesByDate)) {
    const week = weekOf(day);
    minutesByWeek[week] = (minutesByWeek[week] ?? 0) + minutes;
  }

  // Compare unrounded minutes, ignoring floating-point noise at the exact cap.
  const aboveCap = (totals: Record<string, number>, capLU: number) => Object.keys(totals)
    .filter(key => exceedsLoadCap(totals[key] / MINUTES_PER_LU, capLU))
    .sort();

  const overloadedDates = aboveCap(minutesByDate, MAX_LU_PER_DAY);
  const overloadedWeeks = aboveCap(minutesByWeek, MAX_LU_PER_WEEK);
  // Schedule review applies daily overrides only to dates touched by the proposal.
  return { minutesByDate, minutesByWeek, overloadedDates, overloadedWeeks, requiresOverride: overloadedWeeks.length > 0 };
};
