import assert from 'node:assert/strict';
import { calculateBloomLU, calculateQuizDuration, DEFAULT_SECONDS_PER_LEVEL, getSecondsPerLevel } from '../src/lib/engine/calculator';
import { effectiveCDC, getCDCGate, rankInterventions, theoreticalCDC, theoreticalCDCFromBloom } from '../src/lib/engine/cdc';
import { makeOverload } from '../src/lib/engine/detector';
import { computeKClass, effectiveMinutes, getClassTrack, getKTrack } from '../src/lib/engine/k-factors';
import { buildWorkload, chooseIntervention, reviewSchedules, scheduleSteps, test15StudyDates, type Schedule, type TimeReport } from '../src/lib/engine/workload';
import { buildOverloadSolutions, findEarliestSafeDeadline, type PlanContext } from '../src/lib/engine/overload-solutions';
import { checkLateAssignment } from '../src/lib/engine/late-assignment';
import { extractRequestedQuestionCount, parseRequestedFormat, validatePracticeTest } from '../src/lib/test15';
import { buildMathWorkmapPracticeTest, MATH_TEST15_DEFAULT_FORMAT, MATH_WORKMAP_TRAINING_MATERIAL } from '../src/lib/test15-presets';
import { canTeacherEditClassTrack, canTeacherEditTask, canTeacherManageClass, canTeacherManageSubject, type TeacherAccountProfile } from '../src/lib/teacher-permissions';
import type { Task, WorkmapEntry } from '../src/lib/engine/types';
import { classId, assignments } from './data/kclass-1222.json';

const near = (actual: number | null, expected: number) => {
  assert.ok(actual !== null && Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);
};

const { tasks, kClassFor } = computeKClass(assignments);
// Cumulative K_class^(m) = ((m-1)*K_class^(m-1) + K_session^(m)) / m
assert.equal(kClassFor('TOAN').toFixed(3), '1.150');
assert.equal(kClassFor('English').toFixed(3), '0.630');
assert.equal(kClassFor('Vật lý'), 1);

const taskStats = [
  [38.4729166667, 4.71875, 4.71875 / 35, false],
  [48.05625, 8.05625, 8.05625 / 40, true],
  [25, 15, 0.375, true],
  [25.4, 14.6, 0.365, true],
] as const;
assert.equal(tasks.length, taskStats.length);
tasks.forEach(({ avgMinutes, maeMinutes, deviation, shouldAlert }, i) => {
  const [avg, mae, dev, alert] = taskStats[i];
  near(avgMinutes, avg);
  near(maeMinutes, mae);
  near(deviation, dev);
  assert.equal(shouldAlert, alert);
});

const report = (theoryMinutes: number, ...minutes: number[]) => ({
  subject: 'Toán', theoryMinutes, reports: minutes.map(minutes => ({ minutes })),
});
const edge = computeKClass([report(7, ...Array(48).fill(8.05)), report(40, 40.01, 40.01, 0, -1, NaN, Infinity)]);
near(edge.tasks[0].deviation, 0.15);
assert.equal(edge.tasks[0].shouldAlert, false);
near(edge.tasks[1].avgMinutes, 40.01);
near(edge.kClassFor('Toan'), (8.05 / 7 + 40.01 / 40) / 2);
assert.equal(computeKClass([]).kClassFor('Math'), 1);
const invalid = [report(60), report(60, -1, NaN, 0), ...[0, -1, NaN, Infinity].map(theory => report(theory, 10))];
const ignored = computeKClass(invalid);
assert.equal(ignored.kClassFor('Math'), 1);
assert.deepEqual(ignored.tasks, invalid.map(task => ({
  task, avgMinutes: null, maeMinutes: null, deviation: null,
  kSession: null, kClassBefore: null, kClassAfter: null, aiPredictedMinutes: null, aiErrorMinutes: null, shouldAlert: false,
})));
assert.equal(computeKClass([report(100, 115.001)]).tasks[0].shouldAlert, true);
const symmetric = computeKClass([report(100, 80, 120)]);
assert.equal(symmetric.kClassFor('Math'), 1);
assert.equal(symmetric.tasks[0].maeMinutes, 20);
assert.equal(symmetric.tasks[0].shouldAlert, true);
for (const [subject, alias] of [['Vật lý', 'Lí'], ['Tiếng Anh', 'Anh văn'], ['Ngữ văn', 'Văn học'],
  ['Lịch sử', 'Sử'], ['Địa lý', 'Địa'], ['Địa lý', 'Địa lí'], ['Sinh học', 'Sinh'], ['Tin học', 'Tin']]) {
  const calibration = computeKClass([{ ...report(10, 12), subject }, { ...report(10, 16), subject: alias }]);
  assert.equal(calibration.kClassFor(subject), 1.4);
  assert.equal(calibration.kClassFor(alias), 1.4);
}
assert.equal(computeKClass([{ ...report(10, 20), subject: '  ' }]).kClassFor(''), 1);

const trackCases = [
  ['Toán', 1.2, 1.2], [' VAT LY ', 1.2, 1.2], ['Hóa học', 0.8, 1.2],
  ['Tiếng Anh', 1, 1], ['Ngữ văn', 0.9, 0.9], ['Lịch sử', 0.8, 0.8],
  ['Địa lý', 0.8, 0.8], ['GDKT&PL', 0.8, 0.8], ['Tiếng Pháp', 0.8, 0.8],
  ['Sinh học', 0.8, 0.8], ['Tin học', 0.8, 0.8], ['Công nghệ', 0.8, 0.8],
  ['Vật lí', 1.2, 1.2], ['Lí', 1.2, 1.2], ['Lý', 1.2, 1.2], ['Vật  lý', 1.2, 1.2],
  ['Hoá\u00a0 học', 0.8, 1.2], ['Anh', 1, 1], ['Anh văn', 1, 1], ['Văn', 0.9, 0.9], ['Văn học', 0.9, 0.9],
  ['Âm nhạc', 0.8, 0.8], ['', 1, 1], ['  ', 1, 1],
] as const;
assert.equal(getClassTrack(classId), 'toan-ly-anh');
assert.equal(getClassTrack('11/19'), 'toan-ly-hoa');
assert.equal(getClassTrack('11/13'), 'toan-ly-hoa');
for (const [subject, englishTrack, chemistryTrack] of trackCases) {
  assert.equal(getKTrack(classId, subject), englishTrack);
  assert.equal(getKTrack('11/13', subject), chemistryTrack);
  assert.equal(getKTrack('10A1', subject), 1);
}
assert.equal(getKTrack(' 12/22 ', 'HOA HOC', { '12/22': 'toan-ly-hoa' }), 1.2);
assert.equal(getKTrack('12/22', 'Hóa học', { ' 12/22 ': 'toan-ly-hoa' }), 1.2);
assert.equal(getKTrack('10a1', 'Toán', { '10A1': 'toan-ly-anh' }), 1.2);
assert.equal(getKTrack('10A1', 'Toán', { '10a1': 'toan-ly-anh' }), 1.2);
assert.equal(getKTrack('11/13', 'Toán', { '11/13': 'unweighted' }), 1);

const math = { kTrack: getKTrack(classId, 'Math'), kClass: kClassFor('Math') };
const english = { kTrack: getKTrack(classId, 'English'), kClass: kClassFor('English') };
near(effectiveMinutes(40, english), 25.2);
near(effectiveMinutes(40, math), 40 * math.kClass);
assert.equal(effectiveMinutes(40), 40);
assert.equal(effectiveMinutes(40, { kClass: 0 }), 0);

const levels = [{ level: 'l1' }, { level: 'l2' }, { level: 'l3' }, { level: 'l4' }];
assert.deepEqual(getSecondsPerLevel(' Toán  học '), { l1: 37.5, l2: 75, l3: 165, l4: 270 });
assert.deepEqual(getSecondsPerLevel('English'), DEFAULT_SECONDS_PER_LEVEL);
assert.equal(calculateQuizDuration(levels, getSecondsPerLevel('Math')).totalMinutes, 10);
assert.equal(calculateQuizDuration(levels).totalMinutes, 10);
near(calculateBloomLU(65), 65 / 30);
const mixedLevels = [{ level: 'L3' }, { level: ' l4 ' }, { level: null }, {}];
assert.deepEqual(calculateQuizDuration(mixedLevels).countByLevel, { l1: 2, l2: 0, l3: 1, l4: 1 });
assert.equal(theoreticalCDC('quiz'), 1);
assert.equal(theoreticalCDC('quiz', []), 1);
// PDF page 5/33 worked examples:
// Math Oxyz: 15p NB-TH (1.0), 20p VD (3.5), 30p VDC (5.0) => 235/65 = 3.615 -> * 1.2 * 1.2 = 5.21 (Gate 4)
assert.equal(theoreticalCDCFromBloom({ l1: 15, l3: 20, l4: 30 }).toFixed(2), '3.62');
assert.equal(effectiveCDC(theoreticalCDCFromBloom({ l1: 15, l3: 20, l4: 30 }), { kClass: 1.2, kTrack: 1.2 }).toFixed(2), '5.21');
// Literature: 42p NB-TH + chép tay (1.0), 3p VD (3.5) => 52.5/45 = 1.17 -> * 1.0 * 0.8 = 0.93 (Gate 1)
assert.equal(theoreticalCDCFromBloom({ l1: 42, l3: 3 }).toFixed(2), '1.17');
assert.equal(getCDCGate(1.5).gate, 1);
assert.equal(getCDCGate(1.51).gate, 2);
assert.equal(getCDCGate(2.5, { isAtomic: true }).gate, 3);
assert.equal(getCDCGate(3.0).gate, 2);
assert.equal(getCDCGate(4.5).gate, 3);
assert.equal(getCDCGate(4.51).gate, 4);
assert.equal(theoreticalCDC('short_exercise'), 1);
assert.equal(theoreticalCDC('mindmap_short'), 1);
assert.equal(theoreticalCDC('mindmap_long'), 3.5);
assert.equal(theoreticalCDC('presentation_individual'), 3.5);
assert.equal(theoreticalCDC('presentation_group'), 3.5);
assert.equal(theoreticalCDC('project'), 5);
assert.equal(theoreticalCDC('test15'), 5);
assert.equal(theoreticalCDC('unknown' as Task['type']), 3.5);
near(effectiveCDC(3, english), 1.89);

const ranked = rankInterventions([
  { id: 'math-essay', type: 'essay', ...math },
  { id: 'english-quiz', type: 'quiz', questions: levels.slice(0, 2), ...english },
  { id: 'chart', type: 'chart' },
  { id: 'hard-quiz', type: 'quiz', questions: levels.slice(2), ...english },
]);
assert.deepEqual(ranked.map(({ task, actions, gate }) => [task.id, gate.gate, actions]), [
  ['english-quiz', 1, ['optional', 'deadline']],
  ['hard-quiz', 3, ['deadline', 'scope']],
  ['chart', 3, ['deadline', 'scope']],
  ['math-essay', 4, ['deadline']],
]);
assert.deepEqual(rankInterventions([
  { id: 'mixed-quiz', type: 'quiz', questions: mixedLevels },
  { id: 'group-presentation', type: 'presentation_group' },
  { id: 'group-project', type: 'project', isGroup: true },
]).map(r => r.actions), [['deadline', 'scope'], ['deadline', 'scope'], ['deadline']]);

const entry = (date: string, minutes: number): WorkmapEntry => ({
  date, minutes, lu: minutes / 30, task_id: 'math-essay', subject_group: 'natural',
});
const week = [7, 8, 9, 10, 11, 14].map(day => entry(`2026-12-${String(day).padStart(2, '0')}`, 132));
const adjusted = makeOverload(week, e => effectiveMinutes(e.minutes, math));
assert.deepEqual(makeOverload(week).overloadedDates, []);
assert.equal(makeOverload(week).requiresOverride, false);
assert.deepEqual(adjusted.overloadedDates, week.map(e => e.date));
assert.deepEqual(adjusted.overloadedWeeks, ['2026-12-07']);
assert.equal(adjusted.requiresOverride, true);
near(adjusted.minutesByWeek['2026-12-14'], effectiveMinutes(132, math));
assert.equal(week[0].minutes, 132);
const cap = week.slice(0, 5).map(e => ({ ...e, minutes: 150 }));
const atCap = makeOverload(cap, e => effectiveMinutes(e.minutes, { kTrack: 1.2 }));
assert.deepEqual(atCap.overloadedDates, []);
assert.deepEqual(atCap.overloadedWeeks, []);
const aboveCap = makeOverload([...cap, entry(cap[0].date, 0.01)], e => effectiveMinutes(e.minutes, { kTrack: 1.2 }));
assert.deepEqual(aboveCap.overloadedDates, [cap[0].date]);
assert.deepEqual(aboveCap.overloadedWeeks, ['2026-12-07']);
const [sameDay] = week;
const mixedDay = makeOverload([sameDay, { ...entry(sameDay.date, 10), task_id: 'english-quiz', subject_group: 'social' }],
  e => effectiveMinutes(e.minutes, e.task_id === 'english-quiz' ? english : math));
near(mixedDay.minutesByDate[sameDay.date], effectiveMinutes(132, math) + effectiveMinutes(10, english));
assert.deepEqual(mixedDay.overloadedDates, [sameDay.date]);
assert.deepEqual(mixedDay.overloadedWeeks, []);
assert.equal(mixedDay.requiresOverride, false);
const fullWeek = makeOverload([...cap, entry('2026-12-12', 100)]);
assert.deepEqual(fullWeek.overloadedDates, []);
assert.deepEqual(fullWeek.overloadedWeeks, [sameDay.date]);
assert.equal(fullWeek.requiresOverride, true);
assert.deepEqual(makeOverload([]).minutesByDate, {});
const zero = makeOverload([entry(sameDay.date, 0)]);
assert.deepEqual(zero.minutesByWeek, { [sameDay.date]: 0 });
assert.deepEqual(zero.overloadedDates, []);
assert.equal(zero.requiresOverride, false);

const makeTask = (id: string, type: Task['type'], subject_id: string): Task => ({
  id, type, subject_id, class_id: classId, title: id, deadline: '2026-12-13', isGroup: false,
});
const essay = makeTask('existing-essay', 'essay', 'Toán');
const quiz: Task = { ...makeTask('pending-quiz', 'quiz', 'English'), questions: levels.slice(0, 2) };
const reports: TimeReport[] = assignments.flatMap((a, i) => a.reports.map((r, j) => ({
  class_id: classId, subject_id: a.subject, task_key: 'import:' + i, task_id: null,
  task_title: String(i), student_name: String(j), theory_minutes: a.theoryMinutes, actual_minutes: r.minutes,
})));
const elsewhere = { ...essay, id: 'other-class', class_id: '11/13' };
const date = '2026-12-07';
const baseline = [{ ...entry(date, 110), task_id: essay.id }, { ...entry(date, 600), task_id: elsewhere.id }];
const tasksInStore = [essay, elsewhere];
const workload = buildWorkload([...reports, { ...reports[0], class_id: elsewhere.class_id, actual_minutes: 600 }], {}, tasksInStore, baseline);
near(workload.factors(essay).kClass, math.kClass);
near(workload.weekLU(classId, date), effectiveMinutes(110, math) / 30);
const step = { name: 'Quiz', min: 40, lu: 40 / 30, dayOffset: 0 };
const pending = scheduleSteps(quiz, [step], date, date, {}, workload);
const daily = reviewSchedules(tasksInStore, baseline, workload, [pending]);
assert.deepEqual(daily.overloadedDates, [date]);
assert.deepEqual(daily.overloadedWeeks, []);
assert.equal(daily.requiresOverride, true);
assert.deepEqual(daily.ranked.map(r => r.task.id), [quiz.id, essay.id]);
near(pending.entries[0].minutes, 40);
const optional = { ...pending, task: { ...quiz, is_optional: true } };
assert.equal(reviewSchedules(tasksInStore, baseline, workload, [optional]).requiresOverride, false);
near(workload.measure(step.min, optional.task).lu, 0);
near(workload.measure(step.min, optional.task).theoryLU, 40 / 30);

// Saved low-CDC work must also be eligible when the pending assignment is harder.
const oldQuiz = { ...pending, task: { ...quiz, id: 'existing-quiz' },
  entries: pending.entries.map(e => ({ ...e, task_id: 'existing-quiz' })) };
const savedTasks = [oldQuiz.task];
const proposedEssay = { task: essay, entries: baseline.slice(0, 1) };
const recommendations = reviewSchedules(savedTasks, oldQuiz.entries, workload, [proposedEssay]);
assert.equal(recommendations.ranked[0].task.id, oldQuiz.task.id);
const changedQuiz = { ...oldQuiz, task: { ...oldQuiz.task, is_optional: true } };
const afterApply = reviewSchedules(savedTasks, oldQuiz.entries, workload, [proposedEssay, changedQuiz]);
assert.equal(afterApply.requiresOverride, false);
assert.equal(afterApply.entries.filter(e => e.task_id === oldQuiz.task.id).length, 1);
assert.equal(changedQuiz.entries[0].minutes, 40);

// The pending plan spans two weeks. Only its second week exceeds the weekly cap.
const unweighted = buildWorkload([], { [classId]: 'unweighted' }, [], []);
const movedQuiz = { ...pending, entries: pending.entries.map(e => ({ ...e, date: '2026-12-14' })) };
const remainingConflict = reviewSchedules([essay], [{ ...entry(date, 160), task_id: essay.id }],
  unweighted, [movedQuiz], [date]);
assert.deepEqual(remainingConflict.overloadedDates, [date]);

// A cheaper Wednesday task cannot relieve Monday. The first cut helps, but Monday still exceeds 150 minutes.
const chart = { ...makeTask('chart-on-monday', 'chart', 'English'), deadline: date };
const wedQuiz = { ...quiz, id: 'quiz-on-wednesday' };
const saved = [chart, wedQuiz];
const chartEntry = { ...entry(date, 100), task_id: chart.id };
const existing = [chartEntry, { ...entry('2026-12-09', 30), task_id: wedQuiz.id }];
const mondayEssay = { task: essay, entries: [{ ...entry(date, 110), task_id: essay.id }] };
const checkMonday = (adjustment?: Schedule) => reviewSchedules(saved, existing, unweighted,
  adjustment ? [mondayEssay, adjustment] : [mondayEssay]);
const monday = checkMonday();
assert.deepEqual(monday.overloadedWeeks, []);
assert.deepEqual(monday.overloadedDates, [date]);
assert.deepEqual(monday.ranked.map(r => r.task.id), [chart.id, essay.id]);
assert.equal(chooseIntervention(monday.ranked, null, {})?.task.id, chart.id);
const chartContext: PlanContext = {
  current: { task: chart, entries: [chartEntry] }, task: chart, startDate: date, deadline: date, workload: unweighted,
  originalSteps: [{ name: chart.title, min: chartEntry.minutes }], originallyGrouped: false,
  allowScope: true, allowGroup: true, existingMinutesByDate: { [date]: 110 }, review: checkMonday,
};
const cut = buildOverloadSolutions(chartContext, 40).scope!.schedule;
assert.equal(cut.entries[0].minutes, 60);
const partial = checkMonday(cut);
assert.equal(partial.minutesByDate[date], 170);
const changes = { [chart.id]: cut };
assert.equal(chooseIntervention(partial.ranked, null, changes)?.task.id, essay.id);
assert.equal(chooseIntervention(partial.ranked, chart.id, changes)?.task.id, chart.id);
const reapplied = buildOverloadSolutions({ ...chartContext, current: cut }, 40);
assert.deepEqual(reapplied.scope?.schedule.entries, cut.entries);
assert.equal(reapplied.deadline?.evaluation.schedule.entries[0].minutes, 60);
const variantClass = buildWorkload([], {}, [{ ...chart, class_id: ' 10a1 ' }], [chartEntry]);
near(variantClass.weekLU(' 10A1', date), 100 / 30);

const weekBase = [7, 8, 9, 10, 11].map(d => ({ ...entry('2026-12-' + String(d).padStart(2, '0'), 150), task_id: essay.id }));
const split = scheduleSteps(quiz, [{ ...step, date: '2026-12-06' }, { ...step, date: '2026-12-12' }],
  '2026-12-06', '2026-12-12', {}, unweighted);
const weekly = reviewSchedules([essay], weekBase, unweighted, [split]);
assert.deepEqual(weekly.overloadedWeeks, ['2026-12-07']);
assert.deepEqual(weekly.overloadedDates, []);
assert.equal(weekly.requiresOverride, true);
assert.deepEqual(weekly.rankingsByWeek.map(w => w.week), ['2026-12-07']);
assert.equal(weekly.ranked[0].task.id, quiz.id);
const context: PlanContext = {
  task: quiz, current: split, startDate: '2026-12-12', deadline: '2026-12-13', workload: unweighted,
  originalSteps: [step], originallyGrouped: false,
  allowScope: false, allowGroup: true, existingMinutesByDate: weekly.minutesByDate,
  review: replacement => reviewSchedules([essay], weekBase, unweighted, [replacement]),
};
const moved = findEarliestSafeDeadline([step], context);
assert.equal(moved?.evaluation.resolvesAll, true);
assert.ok(moved.evaluation.schedule.entries.every(e => e.date >= '2026-12-14'));

// Tuesday is full. Extending to Wednesday works only when Monday stays available.
const tuesday = '2026-12-08';
const wednesday = '2026-12-09';
const busyTuesday = [{ ...entry(tuesday, 150), task_id: essay.id }];
const twoSteps = [step, step].map((s, i) => ({ ...s, name: String(i), min: 90, lu: 3 }));
const extension = findEarliestSafeDeadline(twoSteps, {
  ...context, startDate: date, deadline: tuesday, existingMinutesByDate: { [tuesday]: 150 },
  review: replacement => reviewSchedules([essay], busyTuesday, unweighted, [replacement]),
});
assert.equal(extension?.deadline, wednesday);
assert.deepEqual(extension.evaluation.schedule.entries.map(e => e.date), [date, wednesday]);

// 15-minute test: automatically scheduled 2 days before test date (D-2 and D-1, 15m each = 30m = 1.0 LU total).
assert.deepEqual(test15StudyDates('2026-12-06'), ['2026-12-04', '2026-12-05']);
const test15Task: Task = { ...makeTask('math-test15', 'test15', 'Toán'), deadline: '2026-12-10' };
const test15Plan = scheduleSteps(test15Task, [{ name: 'KT 15p', min: 15, lu: 0.5, dayOffset: 0 }],
  '2026-12-03', '2026-12-10', {}, workload);
assert.equal(test15Plan.entries.length, 2);
assert.deepEqual(test15Plan.entries.map(e => e.date), ['2026-12-08', '2026-12-09']);
assert.deepEqual(test15Plan.entries.map(e => e.minutes), [15, 15]);
near(test15Plan.entries[0].lu, 0.5);
const test15Load = workload.measure(test15Plan.entries[0].minutes, test15Task);
near(test15Load.minutes, effectiveMinutes(15, math));
near(test15Load.lu, effectiveMinutes(15, math) / 30);
assert.deepEqual(rankInterventions([{ id: test15Task.id, type: 'test15', ...math }])[0].actions, ['deadline']);

// Regression #3: editing a 15-minute test date moves the 2 revision entries to the new D-2 and D-1 (no LU left on old days).
const movedTest15Task: Task = { ...test15Task, deadline: '2026-12-12' };
const movedTest15Plan = scheduleSteps(movedTest15Task, [{ name: movedTest15Task.title, min: 15, lu: 0.5, dayOffset: 0 }],
  '2026-12-03', '2026-12-12', {}, workload);
assert.equal(movedTest15Plan.entries.length, 2);
assert.deepEqual(movedTest15Plan.entries.map(e => e.date), ['2026-12-10', '2026-12-11']);
const movedReview = reviewSchedules([test15Task], test15Plan.entries, workload, [movedTest15Plan]);
const movedTaskEntries = movedReview.entries.filter(e => e.task_id === test15Task.id);
assert.equal(movedTaskEntries.length, 2);
assert.deepEqual(movedTaskEntries.map(e => e.date), ['2026-12-10', '2026-12-11']);
assert.equal(movedReview.entries.some(e => e.date === '2026-12-09'), false);
assert.equal(movedReview.minutesByDate['2026-12-09'], undefined);
near(movedReview.minutesByDate['2026-12-11'], effectiveMinutes(15, math));

// Regression #4: late-assignment check for test15 evaluates the 2-day revision window and suggests earliestWorkDate + 2.
const lateTest15 = checkLateAssignment('2026-12-03', '2026-12-04', new Date(2026, 11, 3, 20, 0), 'vi', 'test15');
assert.equal(lateTest15.earliestWorkDate, '2026-12-04');
assert.equal(lateTest15.isDeadlineTooTight, true);
assert.equal(lateTest15.suggestedDeadline, '2026-12-06');
const okTest15 = checkLateAssignment('2026-12-03', '2026-12-06', new Date(2026, 11, 3, 20, 0), 'en', 'test15');
assert.equal(okTest15.isDeadlineTooTight, false);

// Math 10 MCQ + 2 essay format validation against the 4 Workmap math exams
const mathFormatSpec = parseRequestedFormat(MATH_TEST15_DEFAULT_FORMAT);
assert.deepEqual(mathFormatSpec, { totalCount: 12, mcqCount: 10, shortAnswerCount: 2 });
const mathPreset = buildMathWorkmapPracticeTest();
const mathValidation = validatePracticeTest(mathPreset, mathFormatSpec, MATH_WORKMAP_TRAINING_MATERIAL);
assert.equal(mathValidation.valid, true, mathValidation.valid ? '' : mathValidation.errors.join('; '));

// Per-teacher account permission checks
const mathTeacher: TeacherAccountProfile = {
  id: 't-math', email: 'gv.toan@pct.edu.vn', name: 'Trần Quang Huy', role: 'teacher',
  subjects: ['Toán'], classes: ['12/22'], isFullAccess: false,
};
assert.equal(canTeacherManageSubject(mathTeacher, 'Toán'), true);
assert.equal(canTeacherManageSubject(mathTeacher, 'Ngữ văn'), false);
assert.equal(canTeacherManageClass(mathTeacher, '12/22'), true);
assert.equal(canTeacherManageClass(mathTeacher, '11/13'), false);
assert.equal(canTeacherEditTask(mathTeacher, { class_id: '12/22', subject_id: 'Toán', teacher_name: 'Lê Văn Phúc' }), true);
assert.equal(canTeacherEditTask(mathTeacher, { class_id: '12/22', subject_id: 'Ngữ văn', teacher_name: 'Nguyễn Thị Thu Hà' }), false);
assert.equal(canTeacherEditClassTrack(mathTeacher, '12/22'), false);

// Regression #9: format parser does not double question counts (EN and VI) and rejects ambiguous/conflicting specs.
assert.deepEqual(parseRequestedFormat('10 questions: 6 MCQs and 4 short answers'), {
  totalCount: 10, mcqCount: 6, shortAnswerCount: 4,
});
assert.equal(extractRequestedQuestionCount('10 questions: 6 MCQs and 4 short answers'), 10);
assert.deepEqual(parseRequestedFormat('8 MCQs + 2 short answers'), {
  totalCount: 10, mcqCount: 8, shortAnswerCount: 2,
});
assert.deepEqual(parseRequestedFormat('6 multiple-choice questions and 4 written responses'), {
  totalCount: 10, mcqCount: 6, shortAnswerCount: 4,
});
assert.deepEqual(parseRequestedFormat('6 multiple-choice questions and written responses'), {
  totalCount: null, mcqCount: null, shortAnswerCount: null,
});
assert.deepEqual(parseRequestedFormat('6 MCQs and 4 matching items'), {
  totalCount: null, mcqCount: null, shortAnswerCount: null,
});
for (const format of [
  '6 MCQs and 4 calculation problems',
  '6 multiple-choice questions + 4 free responses',
  '4 calculation problems, 6 short answers',
  '6 câu trắc nghiệm và 4 bài tính toán',
]) {
  assert.deepEqual(parseRequestedFormat(format), {
    totalCount: null, mcqCount: null, shortAnswerCount: null,
  }, format);
}
assert.equal(extractRequestedQuestionCount('6 MCQs and 4 calculation problems'), null);
assert.equal(extractRequestedQuestionCount('8–10 written responses'), null);
assert.deepEqual(parseRequestedFormat('Total: 10 questions (6 MCQs, 4 short answers)'), {
  totalCount: 10, mcqCount: 6, shortAnswerCount: 4,
});
assert.deepEqual(parseRequestedFormat('5 short-answer questions'), {
  totalCount: 5, mcqCount: 0, shortAnswerCount: 5,
});
assert.deepEqual(parseRequestedFormat('10 questions: 6 MCQs and 5 short answers'), {
  totalCount: null, mcqCount: null, shortAnswerCount: null,
});
assert.deepEqual(parseRequestedFormat('8-10 questions'), {
  totalCount: null, mcqCount: null, shortAnswerCount: null,
});

assert.deepEqual(parseRequestedFormat('10 câu: 6 câu trắc nghiệm và 4 câu tự luận ngắn'), {
  totalCount: 10, mcqCount: 6, shortAnswerCount: 4,
});
assert.equal(extractRequestedQuestionCount('10 câu: 6 câu trắc nghiệm và 4 câu tự luận ngắn'), 10);
assert.deepEqual(parseRequestedFormat('10 câu hỏi gồm 6 trắc nghiệm, 4 tự luận'), {
  totalCount: 10, mcqCount: 6, shortAnswerCount: 4,
});
assert.deepEqual(parseRequestedFormat('10 câu trắc nghiệm (6 nhận biết/thông hiểu, 4 vận dụng)'), {
  totalCount: 10, mcqCount: 10, shortAnswerCount: 0,
});
assert.deepEqual(parseRequestedFormat('8 câu trắc nghiệm + 2 câu tự luận ngắn'), {
  totalCount: 10, mcqCount: 8, shortAnswerCount: 2,
});
assert.deepEqual(parseRequestedFormat('10 câu trắc nghiệm, trong đó 4 câu vận dụng'), {
  totalCount: 10, mcqCount: 10, shortAnswerCount: 0,
});
assert.deepEqual(parseRequestedFormat('10 câu trắc nghiệm + tự luận'), {
  totalCount: null, mcqCount: null, shortAnswerCount: null,
});
assert.deepEqual(parseRequestedFormat('8 đến 10 câu trắc nghiệm'), {
  totalCount: null, mcqCount: null, shortAnswerCount: null,
});

// Structured format validation + source grounding check.
const sampleLecture = 'Định luật Ohm cho toàn mạch: cường độ dòng điện tỉ lệ thuận với suất điện động và tỉ lệ nghịch với tổng điện trở.';
const spec10 = parseRequestedFormat('10 questions: 6 MCQs and 4 short answers');
const validMixed = validatePracticeTest({
  title: 'KT 15p Vật lý',
  durationSeconds: 900,
  missingTopics: [],
  questions: [
    ...Array.from({ length: 6 }, (_, i) => ({
      id: `q${i + 1}`,
      type: 'mcq',
      topic: 'Định luật Ohm',
      question: `Câu hỏi trắc nghiệm ${i + 1}`,
      options: ['A. Một', 'B. Hai', 'C. Ba', 'D. Bốn'],
      correctAnswer: 'A. Một',
      explanation: 'Theo định luật Ohm cho toàn mạch.',
      source: 'Định luật Ohm cho toàn mạch',
      estimatedSeconds: 90,
    })),
    ...Array.from({ length: 4 }, (_, i) => ({
      id: `q${i + 7}`,
      type: 'short_answer',
      topic: 'Định luật Ohm',
      question: `Câu hỏi tự luận ${i + 1}`,
      options: [],
      correctAnswer: 'Cường độ dòng điện tỉ lệ thuận với suất điện động.',
      explanation: 'Dựa vào biểu thức định luật Ohm.',
      source: 'cường độ dòng điện tỉ lệ thuận với suất điện động',
      estimatedSeconds: 90,
    })),
  ],
}, spec10, sampleLecture);
assert.equal(validMixed.valid, true);
const badSource = validatePracticeTest({
  title: 'KT 15p Vật lý',
  durationSeconds: 900,
  missingTopics: [],
  questions: Array.from({ length: 3 }, (_, i) => ({
    id: `q${i + 1}`,
    type: 'short_answer',
    topic: 'Định luật Ohm',
    question: `Câu ${i + 1}`,
    options: [],
    correctAnswer: 'Đáp án mẫu',
    explanation: 'Giải thích',
    source: 'Chapter 99 Quantum Gravity',
    estimatedSeconds: 300,
  })),
}, null, sampleLecture);
assert.equal(badSource.valid, false);

console.log(`Engine checks passed (Math K ${kClassFor('Math').toFixed(3)}, English K ${kClassFor('English').toFixed(3)}).`);
