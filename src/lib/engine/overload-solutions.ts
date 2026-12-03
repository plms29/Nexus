import { addDays, format, parseISO } from 'date-fns';
import type { Task } from './types';
import { scheduleSteps, type Schedule, type Workload } from './workload';
import {
  GROUP_SIZE_OPTIONS,
  smallestGroupSize,
  toGroupSteps,
  toReducedScopeSteps,
  type StepLike,
} from './group-planner';

/** Dời hạn nộp xa nhất bao nhiêu ngày khi tìm hạn mới */
const MAX_DEADLINE_EXTENSION_DAYS = 10;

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
