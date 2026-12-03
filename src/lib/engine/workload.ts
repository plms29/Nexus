import { addDays, format, parseISO } from 'date-fns';
import { normalizeClassId } from '../class-utils';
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
  reports: { minutes: number }[];
}

export function taskTheoryMinutes(task: Task, workmap: WorkmapEntry[]) {
  const entries = workmap.filter(e => e.task_id === task.id);
  if (entries.length) return entries.reduce((sum, e) => sum + e.minutes, 0);
  return task.essay_steps?.reduce((sum, step) => sum + step.minutes, 0) ?? 0;
}

function classStatistics(classId: string, reports: TimeReport[], tasks: Task[], workmap: WorkmapEntry[]) {
  const grouped = new Map<string, ReportedTask>();
  for (const row of reports) {
    if (normalizeClassId(row.class_id) !== classId) continue;
    const task = grouped.get(row.task_key) ?? {
      key: row.task_key, title: row.task_title || row.task_key, subject: row.subject_id,
      theoryMinutes: Number(row.theory_minutes), reports: [],
    };
    task.reports.push({ minutes: Number(row.actual_minutes) });
    grouped.set(row.task_key, task);
  }
  for (const task of tasks) {
    if (normalizeClassId(task.class_id) !== classId || grouped.has(task.id)) continue;
    const theoryMinutes = taskTheoryMinutes(task, workmap);
    grouped.set(task.id, { key: task.id, title: task.title, subject: task.subject_id, theoryMinutes, reports: [] });
  }
  return computeKClass([...grouped.values()]);
}

type LoadTask = Pick<Task, 'class_id' | 'subject_id' | 'is_optional'>;

export function buildWorkload(reports: TimeReport[], settings: ClassTrackSettings, tasks: Task[], workmap: WorkmapEntry[]) {
  const classes = new Map<string, ReturnType<typeof classStatistics>>();
  const byId = new Map(tasks.map(t => [t.id, t]));
  function statistics(classId: string) {
    const id = normalizeClassId(classId);
    const cached = classes.get(id);
    if (cached) return cached;
    const result = classStatistics(id, reports, tasks, workmap);
    classes.set(id, result);
    return result;
  }
  function factors(task: LoadTask) {
    return {
      kTrack: getKTrack(task.class_id, task.subject_id, settings),
      kClass: statistics(task.class_id).kClassFor(task.subject_id),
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

/** A 15-minute test counts 0.5 theoretical LU placed on the day before the test date. */
export function test15StudyDate(testDate: string): string {
  try {
    return format(addDays(parseISO(testDate), -1), 'yyyy-MM-dd');
  } catch {
    return testDate;
  }
}

/** Schedule using effective capacity, then attach dates to the original theoretical minutes. */
export function scheduleSteps(task: Task, steps: SchedulableStep[], start: string, deadline: string,
  existingMinutesByDate: Record<string, number>, workload: Workload): Schedule {
  if (task.type === 'test15') {
    const studyDate = test15StudyDate(deadline);
    const label = steps[0]?.name || task.title;
    return {
      task,
      entries: [{
        task_id: task.id,
        date: studyDate,
        step_name: label,
        subject_group: getSubjectGroup(task.subject_id),
        minutes: TEST15_THEORY_MINUTES,
        lu: TEST15_THEORY_MINUTES / MINUTES_PER_LU,
      }],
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
export function reviewSchedules(tasks: Task[], workmap: WorkmapEntry[], workload: Workload, plans: Schedule[]) {
  const changed = new Set(plans.map(p => p.task.id));
  const classId = normalizeClassId(plans[0].task.class_id);
  const classTasks = [...tasks.filter(t => !changed.has(t.id)), ...plans.map(p => p.task)]
    .filter(t => normalizeClassId(t.class_id) === classId);
  const byId = new Map(classTasks.map(t => [t.id, t]));
  const added = plans.flatMap(p => p.entries);
  const entries = [...workmap.filter(e => !changed.has(e.task_id)), ...added].filter(e => byId.has(e.task_id));
  const dates = new Set(added.map(e => e.date));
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
  return { ...totals, overloadedDates, requiresOverride: problemWeeks.size > 0, ranked, rankingsByWeek, entries, byId };
}

export function chooseIntervention<T extends { task: { id: string } }>(
  ranked: T[], selectedId: string | null, changes: Record<string, Schedule>,
) {
  return ranked.find(r => r.task.id === selectedId)
    ?? ranked.find(r => !changes[r.task.id])
    ?? ranked[0];
}
