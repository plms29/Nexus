import { addDays, format, parseISO } from 'date-fns';
import type { Task } from './types';
import { scheduleSteps, type Schedule, type Workload } from './workload';
import { exceedsLoadCap, weekOf } from './detector';
import { MAX_LU_PER_DAY, MAX_LU_PER_WEEK, MINUTES_PER_LU } from './calculator';
import {
  GROUP_SIZE_OPTIONS,
  smallestGroupSize,
  toGroupSteps,
  toReducedScopeSteps,
  type StepLike,
} from './group-planner';

/** Dời hạn nộp xa nhất bao nhiêu ngày khi tìm hạn mới */
const MAX_DEADLINE_EXTENSION_DAYS = 10;

/** Evaluate an existing assignment against the same class load shown in Workmap. */
export function previewExistingInterventions(current: Schedule, workload: Workload,
  baseline: { minutesByDate: Record<string, number>; minutesByWeek: Record<string, number> },
  canBeOptional: boolean, revisionMinutes?: number) {
  const { task, entries } = current;
  if (!entries.length || task.is_optional) return [];
  const before = new Map<string, number>();
  for (const entry of entries) {
    before.set(entry.date, (before.get(entry.date) ?? 0) + workload.measure(entry.minutes, task).minutes);
  }
  function evaluate(after: Map<string, number>, action: 'optional' | 'move' | 'scope', schedule: Schedule) {
    const dates = [...new Set([...before.keys(), ...after.keys()])].sort();
    const weeks = new Map<string, number>();
    const days = dates.map(date => {
      const delta = (after.get(date) ?? 0) - (before.get(date) ?? 0);
      const week = weekOf(date);
      weeks.set(week, (weeks.get(week) ?? baseline.minutesByWeek[week] ?? 0) + delta);
      const original = baseline.minutesByDate[date] ?? 0;
      return { date, before: original / MINUTES_PER_LU, after: Math.max(0, original + delta) / MINUTES_PER_LU };
    });
    const resolves = days.every(day => !exceedsLoadCap(day.after, MAX_LU_PER_DAY))
      && [...weeks.values()].every(minutes => !exceedsLoadCap(minutes / MINUTES_PER_LU, MAX_LU_PER_WEEK));
    return { action, days, resolves, schedule };
  }

  const options = canBeOptional
    ? [evaluate(new Map(), 'optional', { task: { ...task, is_optional: true }, entries })]
    : [];
  const totalTheoryMinutes = entries.reduce((sum, e) => sum + e.minutes, 0);
  if (revisionMinutes !== undefined && totalTheoryMinutes > revisionMinutes) {
    const ratio = revisionMinutes / totalTheoryMinutes;
    const reducedMap = new Map<string, number>();
    const reducedEntries = entries.map(entry => {
      const nextMinutes = Math.max(1, Math.round(entry.minutes * ratio * 10) / 10);
      const effective = workload.measure(nextMinutes, task).minutes;
      reducedMap.set(entry.date, (reducedMap.get(entry.date) ?? 0) + effective);
      return { ...entry, minutes: nextMinutes, lu: nextMinutes / MINUTES_PER_LU };
    });
    options.push(evaluate(reducedMap, 'scope', { task, entries: reducedEntries }));
  }
  const firstDate = [...before.keys()].sort()[0];
  const start = task.demo?.assignedOn ?? firstDate;
  const latest = task.type === 'test15'
    ? format(addDays(parseISO(task.deadline), -1), 'yyyy-MM-dd')
    : task.deadline;
  for (let days = 1; days <= 7; days++) {
    for (const offset of [-days, days]) {
      const moved = new Map([...before].map(([date, minutes]) =>
        [format(addDays(parseISO(date), offset), 'yyyy-MM-dd'), minutes]));
      if ([...moved.keys()].some(date => date < start || date > latest)) continue;
      const movedEntries = entries.map(entry => ({
        ...entry,
        date: format(addDays(parseISO(entry.date), offset), 'yyyy-MM-dd'),
      }));
      const alternative = evaluate(moved, 'move', { task, entries: movedEntries });
      if (alternative.resolves) return [...options, alternative];
    }
  }
  return options;
}

export interface PlanContext {
  startDate: string;
  deadline: string;
  task: Task;
  workload: Workload;
  existingMinutesByDate: Record<string, number>;
  current: Schedule;
  /** Steps before any edits in the preview, including coordination for an existing group task. */
  originalSteps: StepLike[];
  originallyGrouped: boolean;
  allowScope: boolean;
  allowGroup: boolean;
  review: (candidate: Schedule) => {
    overloadedDates: string[]; overloadedWeeks: string[]; minutesByDate: Record<string, number>;
  };
}

export interface PlanEvaluation {
  schedule: Schedule;
  totalMinutes: number;
  maxDayMinutes: number;
  overloadedDates: string[];
  quotaExceeded: boolean;
  resolvesAll: boolean;
}

function assess(schedule: Schedule, ctx: PlanContext): PlanEvaluation {
  const result = ctx.review(schedule);
  const dates = [...result.overloadedDates, ...schedule.entries.map(e => e.date)];
  const totalMinutes = schedule.entries.reduce((sum, e) => sum + ctx.workload.measure(e.minutes, schedule.task).minutes, 0);
  return {
    schedule, totalMinutes, maxDayMinutes: Math.max(0, ...dates.map(d => result.minutesByDate[d] ?? 0)),
    overloadedDates: result.overloadedDates, quotaExceeded: result.overloadedWeeks.length > 0,
    resolvesAll: !result.overloadedDates.length && !result.overloadedWeeks.length,
  };
}

export function evaluatePlan(steps: StepLike[], ctx: PlanContext, deadline = ctx.deadline, start = ctx.startDate) {
  const schedule = scheduleSteps({ ...ctx.task, deadline },
    steps.map(({ name, min }, i) => ({ name, min, lu: min / 30, dayOffset: i })),
    start, deadline, ctx.existingMinutesByDate, ctx.workload);
  return assess(schedule, ctx);
}

export const findEarliestSafeDeadline = (steps: StepLike[], ctx: PlanContext) => {
  for (let i = 1; i <= MAX_DEADLINE_EXTENSION_DAYS; i++) {
    const deadline = format(addDays(parseISO(ctx.deadline), i), 'yyyy-MM-dd');
    const extended = evaluatePlan(steps, ctx, deadline);
    if (extended.resolvesAll) return { deadline, evaluation: extended };
    // A whole-window shift can free an overloaded week when extending alone cannot.
    const start = format(addDays(parseISO(ctx.startDate), i), 'yyyy-MM-dd');
    const evaluation = evaluatePlan(steps, ctx, deadline, start);
    if (evaluation.resolvesAll) return { deadline, evaluation };
  }
  return null;
};

export interface GroupSizeOutcome {
  size: number;
  groupCount: number;
  /** Số người của nhóm ít người nhất, LU mỗi thành viên tính theo nhóm này */
  minMembers: number;
  steps: ReturnType<typeof toGroupSteps>;
  evaluation: PlanEvaluation;
}

export type SolutionId = 'group' | 'deadline' | 'scope';

export interface OverloadSolutions {
  current: PlanEvaluation;
  deadline: { deadline: string; evaluation: PlanEvaluation } | null;
  groupBySize: GroupSizeOutcome[];
  /** Cỡ nhóm nhỏ nhất giải quyết được quá tải, hoặc cỡ có ngày nặng nhất thấp nhất */
  bestGroupSize: number;
  /** Nếu làm nhóm vẫn chưa đủ thì dời hạn thêm tới ngày này */
  groupWithDeadline: { deadline: string; evaluation: PlanEvaluation } | null;
  scope: PlanEvaluation | null;
  recommended: SolutionId;
}

/**
 * Sinh các phương án giảm tải cho một bài đang làm lớp quá tải, mỗi phương án được
 * xếp thử lên workmap thật của lớp để biết nó có thực sự gỡ được quá tải hay không.
 *
 * @param studentCount Sĩ số lớp, dùng để chia nhóm
 */
export const buildOverloadSolutions = (
  ctx: PlanContext,
  studentCount: number
): OverloadSolutions => {
  const current = assess(ctx.current, ctx);
  const currentSteps = ctx.current.entries.map(e => ({ name: e.step_name || ctx.task.title, min: e.minutes }));
  const deadline = findEarliestSafeDeadline(currentSteps, ctx);

  const groupBySize: GroupSizeOutcome[] = GROUP_SIZE_OPTIONS.map(size => {
    const minMembers = smallestGroupSize(studentCount, size);
    const steps = toGroupSteps(currentSteps, minMembers);
    return {
      size,
      groupCount: Math.ceil(studentCount / size),
      minMembers,
      steps,
      evaluation: evaluatePlan(steps, ctx),
    };
  });

  const resolving = groupBySize.find(g => g.evaluation.resolvesAll)
    ?? groupBySize.find(g => g.evaluation.overloadedDates.length === 0);
  const best = resolving
    ?? [...groupBySize].sort((a, b) => a.evaluation.maxDayMinutes - b.evaluation.maxDayMinutes)[0];

  const groupWithDeadline = !best.evaluation.resolvesAll
    ? findEarliestSafeDeadline(best.steps, ctx)
    : null;

  let scope = null;
  if (ctx.allowScope) {
    const reduced = toReducedScopeSteps(ctx.originalSteps);
    const group = !ctx.originallyGrouped && ctx.task.isGroup && ctx.task.student_groups;
    const steps = group ? toGroupSteps(reduced, smallestGroupSize(studentCount, group.size)) : reduced;
    scope = evaluatePlan(steps, ctx);
  }

  // Ưu tiên phương án giữ nguyên hạn nộp và mục tiêu học tập: làm nhóm -> dời hạn -> giảm phạm vi
  const recommended: SolutionId = ctx.allowGroup && best.evaluation.resolvesAll
    ? 'group'
    : deadline?.evaluation.resolvesAll
      ? 'deadline'
      : scope?.resolvesAll
        ? 'scope'
        : ctx.allowGroup ? 'group' : 'deadline';

  return {
    current,
    deadline,
    groupBySize,
    bestGroupSize: best.size,
    groupWithDeadline,
    scope,
    recommended,
  };
};
