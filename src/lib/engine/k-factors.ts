import { normalizeClassId } from '../class-utils';
import { getSubjectKey } from './subject-group';
import type { ClassTrack, KFactors } from './types';

export type ClassTrackSettings = Readonly<Partial<Record<string, ClassTrack>>>;

const DEFAULT_TRACKS: ClassTrackSettings = { '12/22': 'toan-ly-anh', '11/13': 'toan-ly-hoa' };

export const getClassTrack = (classId: string, settings?: ClassTrackSettings): ClassTrack => {
  const id = normalizeClassId(classId);
  return settings?.[id]
    ?? (settings && Object.entries(settings).find(([key, track]) => track && normalizeClassId(key) === id)?.[1])
    ?? DEFAULT_TRACKS[id] ?? 'unweighted';
};

export const getKTrack = (classId: string, subject: string, settings?: ClassTrackSettings): number => {
  const track = getClassTrack(classId, settings);
  if (track === 'unweighted') return 1;

  switch (getSubjectKey(subject)) {
    case '': return 1;
    case 'toan':
    case 'vat ly': return 1.2;
    case 'hoa hoc': return track === 'toan-ly-hoa' ? 1.2 : 0.8;
    case 'tieng anh': return 1;
    case 'ngu van': return 0.9;
    default: return 0.8;
  }
};

export interface TaskTimeReports {
  subject: string;
  theoryMinutes: number;
  reports: readonly { minutes: number }[];
}

export const K_CLASS_ALERT_THRESHOLD = 0.15;

/** Pass tasks for one class, with each task's original theoretical minutes. */
export const computeKClass = <T extends TaskTimeReports>(assignments: readonly T[]) => {
  const totals = new Map<string, { actual: number; theory: number }>();

  const tasks = assignments.map(task => {
    const { theoryMinutes } = task;
    const reports = task.reports.filter(r => Number.isFinite(r.minutes) && r.minutes > 0);
    if (reports.length === 0 || !Number.isFinite(theoryMinutes) || theoryMinutes <= 0) {
      return { task, avgMinutes: null, maeMinutes: null, deviation: null, shouldAlert: false };
    }

    const avgMinutes = reports.reduce((sum, r) => sum + r.minutes, 0) / reports.length;
    const maeMinutes = reports.reduce((sum, r) => sum + Math.abs(r.minutes - theoryMinutes), 0) / reports.length;
    const deviation = maeMinutes / theoryMinutes;

    const key = getSubjectKey(task.subject);
    if (key) {
      const total = totals.get(key) ?? { actual: 0, theory: 0 };
      total.actual += avgMinutes;
      total.theory += theoryMinutes;
      totals.set(key, total);
    }

    // Keep floating-point noise at exactly 15% from generating an alert.
    const shouldAlert = deviation - K_CLASS_ALERT_THRESHOLD > 1e-9;
    return { task, avgMinutes, maeMinutes, deviation, shouldAlert };
  });

  return {
    tasks,
    kClassFor(subject: string): number {
      const total = totals.get(getSubjectKey(subject));
      return total ? total.actual / total.theory : 1;
    },
  };
};

export const applyKFactors = (value: number, { kTrack = 1, kClass = 1 }: KFactors = {}): number =>
  value * kTrack * kClass;

export const effectiveMinutes = (value: number, { kClass = 1 }: KFactors = {}): number =>
  value * kClass;
