import { applyKFactors } from './k-factors';
import { isDecomposableType } from './task-templates';
import type { KFactors, Task, TaskType } from './types';

type QuizQuestion = { level?: string | null };

const CDC_BY_TYPE: Record<Exclude<TaskType, 'quiz'>, number> = {
  short_exercise: 1,
  mindmap_short: 1,
  chart: 3.5,
  mindmap_long: 3.5,
  presentation_individual: 3.5,
  presentation_group: 3.5,
  essay: 5,
  project: 5,
  test15: 5,
};

export const theoreticalCDC = (type: TaskType, questions: readonly QuizQuestion[] = []): number => {
  if (type !== 'quiz') return Object.hasOwn(CDC_BY_TYPE, type) ? CDC_BY_TYPE[type] : 3.5;
  if (questions.length === 0) return 1;

  return questions.reduce((sum, { level }) => {
    const key = level?.trim().toLowerCase();
    return sum + (key === 'l3' || key === 'l4' ? 5 : 1);
  }, 0) / questions.length;
};

export const effectiveCDC = applyKFactors;

export type CDCInterventionAction = 'optional' | 'group' | 'deadline' | 'scope';
export type CDCInterventionTask = Pick<Task, 'id' | 'type'> & KFactors & {
  isGroup?: boolean;
  questions?: readonly QuizQuestion[];
  demo?: Task['demo'];
};

/** Pass all eligible assignments in a class's week, including the pending assignment, with quiz questions loaded. */
export const rankInterventions = <T extends CDCInterventionTask>(tasks: readonly T[]) =>
  tasks.map(task => {
    const difficulty = theoreticalCDC(task.type, task.questions);
    const actions: CDCInterventionAction[] = difficulty === 1 || task.demo?.optionalStudy
      ? ['optional', 'deadline']
      : difficulty === 5 ? ['group', 'deadline'] : ['group', 'deadline', 'scope'];

    if (actions[0] === 'group' && (task.isGroup || task.type === 'presentation_group' || !isDecomposableType(task.type))) actions.shift();
    return { task, theoreticalCDC: difficulty, effectiveCDC: effectiveCDC(difficulty, task), actions };
  }).sort((a, b) => a.effectiveCDC - b.effectiveCDC);
