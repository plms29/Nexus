import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getClassRoster } from '../src/lib/class-roster';
import { calculateQuizDuration, getSecondsPerLevel, MAX_LU_PER_DAY, MAX_LU_PER_WEEK, MINUTES_PER_LU } from '../src/lib/engine/calculator';
import { rankInterventions, theoreticalCDC } from '../src/lib/engine/cdc';
import { makeOverload } from '../src/lib/engine/detector';
import { smallestGroupSize, splitIntoGroups, toGroupSteps, type StepLike } from '../src/lib/engine/group-planner';
import { computeKClass, effectiveMinutes, getKTrack } from '../src/lib/engine/k-factors';
import { buildDateRange, planStepDates } from '../src/lib/engine/step-scheduler';
import { getSubjectGroup } from '../src/lib/engine/subject-group';
import { getTemplateSteps } from '../src/lib/engine/task-templates';
import type { WorkmapEntry } from '../src/lib/engine/types';
import class1222 from './data/kclass-1222.json';
import class1113 from './data/kclass-1113.json';
import legacySeed1222 from './data/legacy-seed-1222.json';
import { CLASS_ID, isLegacyCandidate, isStaleSeedTask, SEED_ROWS, SEED_TASK_PREFIX } from './seed-class-12-22';
import { NOVEMBER_ROWS, NOVEMBER_TEST15_CONFIGS } from './seed-november-12-22';
import { buildWorkload, reviewSchedules } from '../src/lib/engine/workload';
import { previewExistingInterventions } from '../src/lib/engine/overload-solutions';
import { NOVEMBER_DEMO_WEEKS, isClassSubject } from '../src/lib/november-demo';

const { class_settings: [settings], time_reports, tasks, workmap_entries, questions } = SEED_ROWS;
assert.deepEqual(SEED_ROWS.class_settings, [
  { class_id: '12/22', track: 'toan-ly-anh' },
  { class_id: '11/13', track: 'toan-ly-hoa' },
]);
assert.equal(time_reports.length, 192 + 184);

function checkCalibration(fixture: typeof class1222 | typeof class1113, studentCount: number, math: string, english: string) {
  const { classId } = fixture;
  const roster = getClassRoster(classId)?.students;
  assert.ok(roster);
  assert.deepEqual(roster, fixture.roster);
  assert.equal(new Set(roster).size, studentCount);

  const classReports = time_reports.filter(row => row.class_id === classId);
  assert.equal(classReports.length, 4 * studentCount);
  assert.equal(new Set(classReports.map(row => row.task_key)).size, 4);
  const assignments = fixture.assignments.map(({ subject, topic, theoryMinutes, reports }) => {
    const rows = classReports.filter(row => row.task_key === `import:${subject}:${topic}`);
    assert.deepEqual(rows.map(row => row.student_name).sort(), [...roster].sort(), topic);
    assert.ok(rows.every(row => row.task_id === null && row.task_title === topic
      && row.subject_id === subject && row.theory_minutes === theoryMinutes
      && row.actual_minutes > 0 && row.actual_minutes <= 600), topic);
    assert.deepEqual(rows.map(row => ({ student: row.student_name, minutes: row.actual_minutes })), reports);
    return { subject, theoryMinutes, reports: rows.map(row => ({ minutes: row.actual_minutes })) };
  });
  assert.equal(assignments.length, 4);
  const { kClassFor } = computeKClass(assignments);
  assert.equal(kClassFor('Toán').toFixed(3), math);
  assert.equal(kClassFor('Tiếng Anh').toFixed(3), english);
  console.log(`${classId} K-class Math ${math}, English ${english}.`);
  return { roster, kClassFor };
}

const { roster, kClassFor } = checkCalibration(class1222, 48, '1.150', '0.630');
assert.ok(roster.includes('Minh Khoa'));
const { kClassFor: kClass1113 } = checkCalibration(class1113, 46, '0.899', '1.201');
assert.deepEqual(['Toán', 'Tiếng Anh'].map(subject => kClassFor(subject).toFixed(2)), ['1.15', '0.63']);
assert.deepEqual(['Toán', 'Tiếng Anh'].map(subject => kClass1113(subject).toFixed(2)), ['0.90', '1.20']);
assert.equal(getClassRoster(class1113.classId)?.homeroomTeacher, undefined);

assert.equal(new Set(tasks.map(row => row.id)).size, tasks.length, 'Seed task IDs must be unique');
assert.ok(tasks.every(task => task.class_id === CLASS_ID && task.id.startsWith(SEED_TASK_PREFIX) && !isStaleSeedTask(task)));
assert.ok(isStaleSeedTask({ ...tasks[0], id: `${SEED_TASK_PREFIX}1234-8123-a123-123456789abc`, title: 'Old renamed task', deadline: '2026-09-01' }));
assert.equal(legacySeed1222.length, 29);
assert.equal(new Set(legacySeed1222.map(row => JSON.stringify(row))).size, 29);
assert.equal(legacySeed1222.filter(row => row[3] === null).length, 1);
const reseedSql = readFileSync(new URL('../supabase/migrations/20261203110000_seed_class_12_22.sql', import.meta.url), 'utf8');
const sqlSignatures = reseedSql.match(/\$legacy_signatures\$([\s\S]*?)\$legacy_signatures\$/)?.[1];
assert.ok(sqlSignatures, 'The reseed RPC must carry a fixed legacy allowlist');
assert.deepEqual(JSON.parse(sqlSignatures), legacySeed1222, 'The SQL and script legacy allowlists must match');
for (const [subject_id, title, deadline, teacher_name] of legacySeed1222) {
  assert.ok(subject_id && title && deadline && teacher_name !== undefined);
  const legacy = { id: '12345678-1234-4123-a123-123456789abc', class_id: CLASS_ID, subject_id, title, deadline, teacher_name };
  const approved = new Set([legacy.id]);
  assert.ok(isLegacyCandidate(legacy), title);
  assert.ok(!isStaleSeedTask(legacy), 'Matching metadata is not permission to delete');
  assert.ok(isStaleSeedTask(legacy, approved), 'Exact ID approval enables deletion');
  assert.ok(!isStaleSeedTask({ ...legacy, id: '12345678-1234-4123-a123-123456789abd' }, approved));
  assert.ok(!isStaleSeedTask({ ...legacy, class_id: class1113.classId }, approved));
  assert.ok(!isStaleSeedTask({ ...legacy, subject_id: 'Other subject' }, approved));
  assert.ok(!isStaleSeedTask({ ...legacy, title: `Teacher's ${title}` }, approved));
  assert.ok(!isStaleSeedTask({ ...legacy, deadline: '2026-09-19' }, approved));
  assert.ok(!isStaleSeedTask({ ...legacy, teacher_name: 'Other teacher' }, approved));
  assert.ok(!isStaleSeedTask({ ...legacy, id: `${SEED_TASK_PREFIX}1234-4123-a123-123456789abc`, title: 'Teacher-created' }));
}
assert.ok([...workmap_entries, ...questions].every(row => !('id' in row)), 'Child row IDs are DB-generated');
const subjects = new Map(tasks.map(task => [task.id, task.subject_id]));
const dates = workmap_entries.map(entry => entry.date).sort();
assert.equal(dates[0], '2026-09-06');
assert.equal(dates.at(-1), '2026-09-18');
assert.ok(workmap_entries.every(entry => entry.minutes > 0 && entry.lu === entry.minutes / MINUTES_PER_LU
  && subjects.has(entry.task_id)), 'DB rows must keep theory minutes and LU');

const factors = (subject: string) => ({
  kTrack: getKTrack(CLASS_ID, subject, { [CLASS_ID]: settings.track }),
  kClass: kClassFor(subject),
});
const essayId = 'live-essay';
const essaySubject = 'Ngữ văn';
subjects.set(essayId, essaySubject);
const effectiveForEntry = (entry: WorkmapEntry) => {
  const subject = subjects.get(entry.task_id);
  assert.ok(subject);
  return effectiveMinutes(entry.minutes, factors(subject));
};
const baseline = makeOverload(workmap_entries, effectiveForEntry);
assert.deepEqual(baseline.overloadedDates, []);
assert.deepEqual(baseline.overloadedWeeks, []);
const demoWeeks = ['2026-09-07', '2026-09-14'];
for (const [index, monday] of demoWeeks.entries()) {
  const pct = baseline.minutesByWeek[monday] / (MAX_LU_PER_WEEK * MINUTES_PER_LU);
  assert.ok(Math.abs(pct - [0.78, 0.82][index]) <= 0.02, `${monday}: ${(100 * pct).toFixed(1)}% of weekly capacity`);
}

const demoDates = buildDateRange('2026-09-07', '2026-09-09');
const dailyCap = MAX_LU_PER_DAY * MINUTES_PER_LU;
for (const date of demoDates) {
  const minutes = baseline.minutesByDate[date];
  assert.ok(minutes >= 100 && minutes < dailyCap, `${date}: ${minutes.toFixed(1)} effective minutes`);
}

const individual = getTemplateSteps('essay', false);
assert.equal(individual.reduce((sum, step) => sum + step.min, 0), 115);
function previewEssay(steps: StepLike[]) {
  const placement = planStepDates(steps.map((step, dayOffset) => {
    const min = effectiveMinutes(step.min, factors(essaySubject));
    return { ...step, min, lu: min / MINUTES_PER_LU, dayOffset };
  }), demoDates, baseline.minutesByDate);
  const pending = steps.map(({ min, name }, index): WorkmapEntry => ({
    date: placement[index],
    task_id: essayId,
    subject_group: getSubjectGroup(essaySubject),
    minutes: min,
    lu: min / MINUTES_PER_LU,
    step_name: name,
  }));
  return makeOverload([...workmap_entries, ...pending], effectiveForEntry);
}
const solo = previewEssay(individual);
assert.ok(solo.overloadedDates.length > 0 && solo.overloadedDates.every(day => demoDates.includes(day)));
assert.deepEqual(solo.overloadedWeeks, []);

const groupSize = 5;
const groupPlan = splitIntoGroups(roster, groupSize, () => 0.5);
const fewestMembers = smallestGroupSize(roster.length, groupSize);
assert.equal(groupPlan.groups.length, 10);
assert.equal(fewestMembers, 4);
assert.ok(groupPlan.groups.every(group => group.members.length >= fewestMembers && group.members.length <= groupSize));
assert.deepEqual(groupPlan.groups.flatMap(group => group.members).sort(), [...roster].sort());
const grouped = previewEssay(toGroupSteps(individual, fewestMembers));
assert.deepEqual(grouped.overloadedWeeks, []);
assert.ok(Math.max(...demoDates.map(date => grouped.minutesByDate[date])) <
  Math.max(...demoDates.map(date => solo.minutesByDate[date])));

const weekTaskIds = new Set(workmap_entries.filter(entry => entry.date >= demoWeeks[0] && entry.date < demoWeeks[1])
  .map(entry => entry.task_id));
const ranked = rankInterventions([
  ...tasks.filter(task => weekTaskIds.has(task.id) && !task.is_optional).map(task => ({
    ...task, questions: questions.filter(question => question.task_id === task.id), ...factors(task.subject_id),
  })),
  { id: essayId, type: 'essay', ...factors(essaySubject) },
]);
const [first] = ranked;
const englishQuiz = tasks.find(task => task.id === first.task.id && task.type === 'quiz' && task.subject_id === 'Tiếng Anh');
assert.ok(englishQuiz, 'The English quiz must be the first intervention candidate');
assert.deepEqual(first.actions, ['optional', 'deadline']);
assert.equal(first.theoreticalCDC, 1);
assert.equal(first.effectiveCDC.toFixed(3), '0.630');
const quizQuestions = questions.filter(question => question.task_id === englishQuiz.id);
assert.equal(quizQuestions.length, 15);
assert.equal(new Set(quizQuestions.map(question => question.question_text)).size, 15);
assert.ok(quizQuestions.every(question => question.options.includes(question.correct_answer)));
const quizEntries = workmap_entries.filter(entry => entry.task_id === englishQuiz.id);
assert.equal(quizEntries.length, 1);
assert.ok(demoDates.includes(quizEntries[0].date));
assert.equal(quizEntries[0].minutes, calculateQuizDuration(quizQuestions, getSecondsPerLevel('Tiếng Anh')).totalMinutes);
assert.ok(tasks.filter(task => task.subject_id === 'Toán'
  && theoreticalCDC(task.type, questions.filter(question => question.task_id === task.id)) === 5).length >= 3);

console.log(`Weekly effective LU: ${demoWeeks.map(day => (baseline.minutesByWeek[day] / MINUTES_PER_LU).toFixed(2)).join(', ')} / ${MAX_LU_PER_WEEK}.`);
console.log(`Sep 7–9 effective minutes: ${demoDates.map(day => baseline.minutesByDate[day].toFixed(1)).join(', ')}.`);
console.log(`Solo essay overload: ${solo.overloadedDates.join(', ')}. Group work reduces the peak. First optional candidate: ${englishQuiz.title}.`);

const novemberTasks = NOVEMBER_ROWS.tasks.map(task => ({ ...task, isGroup: task.is_group }));
const novemberEntries = NOVEMBER_ROWS.workmap_entries;
const novemberReports = NOVEMBER_ROWS.time_reports;
assert.equal(novemberTasks.length, 16, 'Must have exactly 16 milestones from 10/11 to 05/12/2026');
assert.equal(NOVEMBER_TEST15_CONFIGS.length, 4, 'Must configure all 4 test15 subjects');
assert.equal(novemberTasks[0].demo.assignedOn, '2026-11-10');
assert.equal(novemberTasks.at(-1)?.deadline, '2026-12-05');
assert.ok(
  novemberTasks
    .filter(t => t.subject_id === 'Tiếng Anh' && t.type === 'short_exercise')
    .every(t => t.demo.teacherMinutes === 30),
  'English Urbanization & Green Living teacher estimate must be 30 minutes'
);
assert.equal(novemberReports.length, 480);
assert.equal(novemberTasks.filter(task => task.demo.attachment).length, 10);
assert.deepEqual(NOVEMBER_DEMO_WEEKS.map(({ start, end }) => [start, end]), [
  ['2026-11-09', '2026-11-15'], ['2026-11-16', '2026-11-22'],
  ['2026-11-23', '2026-11-29'], ['2026-11-30', '2026-12-06'],
]);
assert.equal(isClassSubject('12/22', 'Hóa học'), false);
assert.equal(isClassSubject('12/22', 'Sinh học'), false);
assert.equal(isClassSubject('11/13', 'Hóa học'), true);
for (const key of new Set(novemberReports.map(report => report.task_key))) {
  assert.equal(new Set(novemberReports.filter(report => report.task_key === key).map(report => report.student_name)).size, 48);
}
const demoLoad = buildWorkload(novemberReports, {}, novemberTasks, novemberEntries, '2026-12-03');
const subjectsForDemo = ['Toán', 'Vật lý', 'Tiếng Anh'];
assert.deepEqual(['2026-11-15', '2026-11-22', '2026-11-29', '2026-12-06'].map(date => subjectsForDemo
  .map(subject => demoLoad.statistics(CLASS_ID, date).kClassFor(subject).toFixed(3))), [
  ['1.162', '1.234', '0.625'],
  ['1.197', '1.251', '0.625'],
  ['1.192', '1.251', '0.630'],
  ['1.206', '1.261', '0.630'],
]);

const reviewFor = (subject: string, date: string) => {
  const task = novemberTasks.find(t => t.subject_id === subject &&
    novemberEntries.some(e => e.task_id === t.id && e.date === date));
  assert.ok(task);
  return reviewSchedules(novemberTasks, novemberEntries, demoLoad, [{
    task, entries: novemberEntries.filter(e => e.task_id === task.id && e.date === date),
  }]);
};
assert.equal(reviewFor('Toán', '2026-11-12').requiresOverride, false);
assert.equal(reviewFor('Toán', '2026-11-27').requiresOverride, false);
assert.deepEqual(reviewFor('Ngữ văn', '2026-12-03').overloadedDates, ['2026-12-03']);
const decemberWork = reviewFor('Ngữ văn', '2026-12-03');
const firstCandidate = decemberWork.ranked[0];
assert.equal(firstCandidate.task.subject_id, 'Tiếng Anh');
assert.equal(firstCandidate.gate.gate, 1);
const alternatives = previewExistingInterventions({
  task: firstCandidate.task,
  entries: novemberEntries.filter(entry => entry.task_id === firstCandidate.task.id),
}, demoLoad, makeOverload(demoLoad.projected), firstCandidate.actions.includes('optional'));
assert.ok(alternatives.some(option => option.action === 'optional' && option.resolves));
// All 4 CDC gates are represented across the Week 3–4 intervention tasks
const week34Gates = new Set(
  rankInterventions(
    novemberTasks.filter(t => t.demo.phase === 2).map(t => ({ ...t, ...demoLoad.factors(t) }))
  ).map(r => r.gate.gate)
);
assert.deepEqual([...week34Gates].sort(), [1, 2, 3, 4], 'All 4 CDC gates must appear in Phase 2');
const geography = novemberTasks.find(task => task.subject_id === 'Địa lý')!;
const geographyRanking = rankInterventions([{ ...geography, ...demoLoad.factors(geography) }])[0];
assert.equal(geographyRanking.effectiveCDC.toFixed(2), '3.20');
assert.equal(geographyRanking.gate.gate, 3);
assert.equal(demoLoad.measure(45, geography).lu, 1.5);
const business = novemberTasks.find(task => task.subject_id === 'GDKT&PL')!;
assert.ok(business.student_groups?.groups.every(group => group.members.length === 6));
assert.equal(novemberEntries.filter(entry => entry.task_id === business.id).reduce((sum, entry) => sum + entry.minutes, 0), 45);
console.log('November demo: 16 milestones (10/11–05/12/2026), 480 dated reports, 4 CDC gates, 30-min English, December 3 overload & Geography Gate 3 verified.');
