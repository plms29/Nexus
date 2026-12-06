import { addDays, format, parseISO } from 'date-fns';
import { normalizeClassId } from '../class-utils';
import { now } from '../demo-clock';
import { MINUTES_PER_LU, TEST15_THEORY_MINUTES } from './calculator';
import { rankInterventions } from './cdc';
import { makeOverload, weekOf } from './detector';
import { computeKClass, effectiveMinutes, getKTrack, type ClassTrackSettings } from './k-factors';
import { buildDateRange, planStepDates, type SchedulableStep } from './step-scheduler';
import { getSubjectGroup } from './subject-group';
import type { Task, WorkmapEntry } from './types';

export interface TimeReport {
  class_id: string;
  subject_id: string;
  task_key: string;
  task_id: string | null;
  task_title: string | null;
  student_name: string;
  theory_minutes: number;
  actual_minutes: number;
  reported_on?: string | null;
  created_at?: string | null;
}

export interface Schedule {
  task: Task;
  entries: WorkmapEntry[];
}

interface ReportedTask {
  key: string;
  title: string;
  subject: string;
  theoryMinutes: number;
  reportedOn?: string;
  reports: { minutes: number }[];
}

export function taskTheoryMinutes(task: Task, workmap: WorkmapEntry[]) {
  const entries = workmap.filter(e => e.task_id === task.id);
  if (entries.length) return entries.reduce((sum, e) => sum + e.minutes, 0);
  return task.essay_steps?.reduce((sum, step) => sum + step.minutes, 0) ?? 0;
}

function classStatistics(classId: string, reports: TimeReport[], tasks: Task[], workmap: WorkmapEntry[],
  asOf: string, historical: boolean) {
  const grouped = new Map<string, ReportedTask>();
  const importedTasks = new Map(tasks.filter(task => task.demo?.reportKey)
    .map(task => [task.demo!.reportKey, task]));
  const submitted = new Map<string, Map<string, TimeReport>>();
  for (const row of reports) {
    const date = row.reported_on ?? (historical ? row.created_at?.slice(0, 10) : undefined);
    if (normalizeClassId(row.class_id) !== classId || (date && date > asOf)) continue;
    const key = (row.reported_on && importedTasks.get(row.task_key)?.id) || row.task_key;
    const students = submitted.get(key) ?? new Map<string, TimeReport>();
    const name = row.student_name.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('vi').trim();
    const existing = students.get(name);
    if (!existing || (existing.reported_on && !row.reported_on)) students.set(name, row);
    submitted.set(key, students);
  }
  for (const [key, students] of submitted) {
    const rows = [...students.values()];
    const first = rows[0];
    grouped.set(key, {
      key, title: first.task_title || key, subject: first.subject_id,
      theoryMinutes: Number(first.theory_minutes),
      reportedOn: first.reported_on ?? first.created_at?.slice(0, 10) ?? undefined,
      reports: rows.map(row => ({ minutes: Number(row.actual_minutes) })),
    });
  }
  for (const task of tasks) {
    if (normalizeClassId(task.class_id) !== classId || grouped.has(task.id)) continue;
    const theoryMinutes = taskTheoryMinutes(task, workmap);
    grouped.set(task.id, {
      key: task.id, title: task.title, subject: task.subject_id, theoryMinutes,
      reportedOn: task.deadline,
      reports: [],
    });
  }
  const ordered = [...grouped.values()].sort((a, b) =>
    (a.reportedOn ?? '9999-12-31').localeCompare(b.reportedOn ?? '9999-12-31') || a.key.localeCompare(b.key)
  );
  return computeKClass(ordered);
}

type LoadTask = Pick<Task, 'class_id' | 'subject_id' | 'is_optional' | 'demo'>;

export function buildWorkload(reports: TimeReport[], settings: ClassTrackSettings, tasks: Task[], workmap: WorkmapEntry[],
  today = format(now(), 'yyyy-MM-dd')) {
  const classes = new Map<string, ReturnType<typeof classStatistics>>();
  const byId = new Map(tasks.map(t => [t.id, t]));
  function statistics(classId: string, asOf?: string) {
    const id = normalizeClassId(classId);
    const key = `${id}:${asOf ?? ''}`;
    const cached = classes.get(key);
    if (cached) return cached;
    const result = classStatistics(id, reports, tasks, workmap, asOf ?? today, asOf !== undefined);
    classes.set(key, result);
    return result;
  }
  function factors(task: LoadTask, asOf?: string) {
    return {
      kTrack: getKTrack(task.class_id, task.subject_id, settings),
      kClass: statistics(task.class_id, asOf).kClassFor(task.subject_id),
    };
  }
  function measure(theoryMinutes: number, task?: LoadTask) {
    const coefficients = task ? factors(task) : { kTrack: 1, kClass: 1 };
    const minutes = task?.is_optional ? 0 : effectiveMinutes(theoryMinutes, coefficients);
    return { ...coefficients, theoryMinutes, theoryLU: theoryMinutes / MINUTES_PER_LU, minutes, lu: minutes / MINUTES_PER_LU };
  }
  const projected = workmap.map(entry => ({ ...entry, ...measure(entry.minutes, byId.get(entry.task_id)) }));
  const weekly = new Map<string, Record<string, number>>();
  for (const entry of projected) {
    const task = byId.get(entry.task_id);
    if (!task) continue;
    const classId = normalizeClassId(task.class_id);
    const totals = weekly.get(classId) ?? {};
    const week = weekOf(entry.date);
    totals[week] = (totals[week] ?? 0) + entry.minutes;
    weekly.set(classId, totals);
  }
  const weekLU = (classId: string, date: string) => (weekly.get(normalizeClassId(classId))?.[weekOf(date)] ?? 0) / MINUTES_PER_LU;
  return { statistics, factors, measure, projected, weekLU };
}

export type Workload = ReturnType<typeof buildWorkload>;

/**
 * Bài kiểm tra 15 phút tự động đặt lịch ôn trước 2 ngày trên Workmap
 * (VD: kiểm tra ngày 06/12 -> tự sinh 1 đề ôn thử vào ngày 04/12 và 05/12).
 */
export function test15StudyDates(testDate: string): [string, string] {
  try {
    const parsed = parseISO(testDate);
    return [
      format(addDays(parsed, -2), 'yyyy-MM-dd'),
      format(addDays(parsed, -1), 'yyyy-MM-dd'),
    ];
  } catch {
    return [testDate, testDate];
  }
}

/** Ngày ôn tập sát ngày kiểm tra nhất (trước ngày kiểm tra 1 ngày). */
export function test15StudyDate(testDate: string): string {
  return test15StudyDates(testDate)[1];
}

/** Schedule using effective capacity, then attach dates to the original theoretical minutes. */
export function scheduleSteps(task: Task, steps: SchedulableStep[], start: string, deadline: string,
  existingMinutesByDate: Record<string, number>, workload: Workload): Schedule {
  if (task.type === 'test15') {
    const [dayMinus2, dayMinus1] = test15StudyDates(deadline);
    const label = steps[0]?.name || task.title;
    const perDayMinutes = task.demo
      ? Math.max(5, Math.round(((steps[0]?.min ?? TEST15_THEORY_MINUTES * 2) / 2) * 10) / 10)
      : TEST15_THEORY_MINUTES;
    const subject_group = getSubjectGroup(task.subject_id);
    return {
      task,
      entries: [
        {
          task_id: task.id,
          date: dayMinus2,
          step_name: `${label} · Ôn tự động trước 2 ngày (Đề ôn #1)`,
          subject_group,
          minutes: perDayMinutes,
          lu: perDayMinutes / MINUTES_PER_LU,
        },
        {
          task_id: task.id,
          date: dayMinus1,
          step_name: `${label} · Ôn tự động trước 1 ngày (Đề ôn #2)`,
          subject_group,
          minutes: perDayMinutes,
          lu: perDayMinutes / MINUTES_PER_LU,
        },
      ],
    };
  }
  const dates = planStepDates(steps.map(s => ({ ...s, min: workload.measure(s.min, task).minutes })),
    buildDateRange(start, deadline), existingMinutesByDate);
  return { task, entries: steps.map((s, i) => ({
    task_id: task.id, date: dates[i], step_name: s.name, subject_group: getSubjectGroup(task.subject_id),
    minutes: s.min, lu: s.min / MINUTES_PER_LU,
  })) };
}

/** Overlay proposed changes once and check every day/week touched by the new schedules. */
export function reviewSchedules(tasks: Task[], workmap: WorkmapEntry[], workload: Workload, plans: Schedule[],
  conflictDates: readonly string[] = []) {
  const changed = new Set(plans.map(p => p.task.id));
  const classId = normalizeClassId(plans[0].task.class_id);
  const classTasks = [...tasks.filter(t => !changed.has(t.id)), ...plans.map(p => p.task)]
    .filter(t => normalizeClassId(t.class_id) === classId);
  const byId = new Map(classTasks.map(t => [t.id, t]));
  const added = plans.flatMap(p => p.entries);
  const entries = [...workmap.filter(e => !changed.has(e.task_id)), ...added].filter(e => byId.has(e.task_id));
  const dates = new Set([...added.map(e => e.date), ...conflictDates]);
  const weeks = new Set([...dates].map(weekOf));
  const totals = makeOverload(entries.filter(e => weeks.has(weekOf(e.date))), e => workload.measure(e.minutes, byId.get(e.task_id)).minutes);
  const overloadedDates = totals.overloadedDates.filter(d => dates.has(d));
  const problemWeeks = new Set([...totals.overloadedWeeks, ...overloadedDates.map(weekOf)]);
  const contributing = entries.filter(e => e.minutes > 0 &&
    (overloadedDates.includes(e.date) || totals.overloadedWeeks.includes(weekOf(e.date))));
  const candidates = new Set(contributing.map(e => e.task_id));
  const ranked = rankInterventions(classTasks.filter(t => candidates.has(t.id) && !t.is_optional)
    .map(t => ({ ...t, ...workload.factors(t) })));
  const rankingsByWeek = [...problemWeeks].sort().map(week => {
    const ids = new Set(contributing.filter(e => weekOf(e.date) === week).map(e => e.task_id));
    return { week, tasks: ranked.filter(r => ids.has(r.task.id)) };
  });

  // Cổng 4: phát hiện ≥ 2 bài Cổng 4 trùng ngày để báo đồng thời GV liên quan & GVCN
  const gate4Ids = new Set(ranked.filter(r => r.gate.gate === 4).map(r => r.task.id));
  const gate4Collisions = [...dates].sort().map(date => {
    const taskIds = [...new Set(entries.filter(e => e.date === date && gate4Ids.has(e.task_id)).map(e => e.task_id))];
    return { date, tasks: taskIds.map(id => byId.get(id)!).filter(Boolean) };
  }).filter(item => item.tasks.length >= 2);

  return { ...totals, overloadedDates, requiresOverride: problemWeeks.size > 0, ranked, rankingsByWeek, gate4Collisions, entries, byId };
}

export function chooseIntervention<T extends { task: { id: string } }>(
  ranked: T[], selectedId: string | null, changes: Record<string, Schedule>,
) {
  return ranked.find(r => r.task.id === selectedId)
    ?? ranked.find(r => !changes[r.task.id])
    ?? ranked[0];
}
