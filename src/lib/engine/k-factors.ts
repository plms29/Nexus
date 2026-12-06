import { normalizeClassId } from '../class-utils';
import { getSubjectKey } from './subject-group';
import type { ClassTrack, KFactors } from './types';

export type ClassTrackSettings = Readonly<Partial<Record<string, ClassTrack>>>;

const DEFAULT_TRACKS: ClassTrackSettings = {
  '12/22': 'toan-ly-anh',
  '11/19': 'toan-ly-hoa',
  '11/13': 'toan-ly-hoa',
};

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

/**
 * Công thức cập nhật chỉ số K-class và sai số MAE theo tài liệu:
 * - T_actual = (1/N) * Σ t_i
 * - MAE = (1/N) * Σ |t_i - T_theory|
 * - δ = MAE / T_theory (cảnh báo khi δ > 15%)
 * - K_session^(m) = T_actual^(m) / T_theory^(m)
 * - K_class^(m) = ((m - 1) * K_class^(m - 1) + K_session^(m)) / m
 */
export const computeKClass = <T extends TaskTimeReports>(assignments: readonly T[]) => {
  const series = new Map<string, { count: number; kClass: number }>();

  const tasks = assignments.map(task => {
    const { theoryMinutes } = task;
    const reports = task.reports.filter(r => Number.isFinite(r.minutes) && r.minutes > 0);
    if (reports.length === 0 || !Number.isFinite(theoryMinutes) || theoryMinutes <= 0) {
      return {
        task,
        avgMinutes: null,
        maeMinutes: null,
        deviation: null,
        kSession: null,
        kClassBefore: null,
        kClassAfter: null,
        aiPredictedMinutes: null,
        aiErrorMinutes: null,
        shouldAlert: false,
      };
    }

    const avgMinutes = reports.reduce((sum, r) => sum + r.minutes, 0) / reports.length;
    const maeMinutes = reports.reduce((sum, r) => sum + Math.abs(r.minutes - theoryMinutes), 0) / reports.length;
    const deviation = maeMinutes / theoryMinutes;
    const kSession = avgMinutes / theoryMinutes;

    const key = getSubjectKey(task.subject);
    let kClassBefore = 1;
    let kClassAfter = kSession;
    if (key) {
      const prev = series.get(key) ?? { count: 0, kClass: 1 };
      kClassBefore = prev.count === 0 ? 1 : prev.kClass;
      const m = prev.count + 1;
      kClassAfter = ((m - 1) * prev.kClass + kSession) / m;
      series.set(key, { count: m, kClass: kClassAfter });
    }

    const aiPredictedMinutes = theoryMinutes * kClassBefore;
    const aiErrorMinutes = Math.abs(avgMinutes - aiPredictedMinutes);

    // Keep floating-point noise at exactly 15% from generating an alert.
    const shouldAlert = deviation - K_CLASS_ALERT_THRESHOLD > 1e-9;
    return {
      task,
      avgMinutes,
      maeMinutes,
      deviation,
      kSession,
      kClassBefore,
      kClassAfter,
      aiPredictedMinutes,
      aiErrorMinutes,
      shouldAlert,
    };
  });

  return {
    tasks,
    kClassFor(subject: string): number {
      const state = series.get(getSubjectKey(subject));
      return state ? state.kClass : 1;
    },
  };
};

/** CDC_thực tế = CDC_lý thuyết × K_class × K_track */
export const applyKFactors = (value: number, { kTrack = 1, kClass = 1 }: KFactors = {}): number =>
  value * kTrack * kClass;

/** LU_thực tế = LU_Bloom × K_class (tương đương T_thực tế = T_theory × K_class) */
export const effectiveMinutes = (value: number, { kClass = 1 }: KFactors = {}): number =>
  value * kClass;
