'use client';

import { useState } from 'react';
import { format, parseISO } from 'date-fns';
import { AssignmentAttachment } from '../AssignmentAttachment';
import { CDCDetails } from './CDCDetails';
import { useTranslate } from '@/lib/i18n';
import { MAX_LU_PER_DAY, MAX_LU_PER_WEEK, MINUTES_PER_LU } from '@/lib/engine/calculator';
import { rankInterventions } from '@/lib/engine/cdc';
import { previewExistingInterventions } from '@/lib/engine/overload-solutions';
import { makeOverload } from '@/lib/engine/detector';
import { taskTheoryMinutes, type Workload } from '@/lib/engine/workload';
import type { Task, WorkmapEntry } from '@/lib/engine/types';
import { NOVEMBER_DEMO_CLASS, NOVEMBER_DEMO_REDUCTIONS, NOVEMBER_DEMO_SUBJECTS, NOVEMBER_DEMO_WEEKS } from '@/lib/november-demo';

const dateLabel = (date: string) => format(parseISO(date), 'dd/MM');

export function NovemberCalibration({ tasks, workmap, workload }: {
  tasks: Task[];
  workmap: WorkmapEntry[];
  workload: Workload;
}) {
  const tr = useTranslate();
  const [selected, setSelected] = useState(4);
  const [expanded, setExpanded] = useState<string | null>();
  const week = NOVEMBER_DEMO_WEEKS[selected - 1];
  const demoTasks = tasks.filter(t => t.class_id === NOVEMBER_DEMO_CLASS && t.demo);
  if (!demoTasks.length) return null;
  const stats = workload.statistics(NOVEMBER_DEMO_CLASS, week.end);
  const latest = workload.statistics(NOVEMBER_DEMO_CLASS);
  const inWeek = (date: string) => date >= week.start && date <= week.end;
  const classTasks = tasks.filter(task => task.class_id === NOVEMBER_DEMO_CLASS);
  const classIds = new Set(classTasks.map(task => task.id));
  const projected = workload.projected.filter(entry => classIds.has(entry.task_id));
  const overload = makeOverload(projected);
  const overloadDates = overload.overloadedDates.filter(inWeek);
  const overloadedWeek = overload.overloadedWeeks.includes(week.start);
  const entriesByTask = new Map(classTasks.map(task => [task.id, workmap.filter(entry => entry.task_id === task.id)]));
  const assignments = demoTasks.filter(task => {
    const first = entriesByTask.get(task.id)?.map(entry => entry.date).sort()[0];
    return inWeek(first ?? task.deadline);
  }).sort((a, b) => a.deadline.localeCompare(b.deadline) || a.title.localeCompare(b.title, 'vi'));

  const cases = rankInterventions(classTasks.filter(task => !task.is_optional
    && (entriesByTask.get(task.id)?.some(entry => entry.minutes > 0 && inWeek(entry.date)
      && (overloadedWeek || overloadDates.includes(entry.date))) || (inWeek(task.deadline) && task.demo?.conflict)))
    .map(task => ({ ...task, ...workload.factors(task) })));
  const expandedId = expanded === undefined ? cases[0]?.task.id : expanded;

  return <div className="space-y-3 rounded-xl border border-blue-100 bg-blue-50/50 p-3">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h3 className="font-bold text-slate-900">{tr('K class hiện tại')} · {NOVEMBER_DEMO_CLASS}</h3>
      <p className="text-xs text-slate-600">{tr('Dữ liệu mô phỏng')} · 09/11–06/12/2026</p>
    </div>
    <dl className="flex flex-wrap gap-x-5 gap-y-1">
      {NOVEMBER_DEMO_SUBJECTS.map(subject => <div className="flex gap-2" key={subject}>
        <dt>{tr(subject)}</dt><dd className="font-bold tabular-nums text-blue-900">{latest.kClassFor(subject).toFixed(3)}</dd>
      </div>)}
    </dl>

    <div className="grid grid-cols-2 gap-2 lg:grid-cols-4" aria-label={tr('K class lũy kế theo tuần')}>
      {NOVEMBER_DEMO_WEEKS.map(period => {
        const snapshot = workload.statistics(NOVEMBER_DEMO_CLASS, period.end);
        return <button key={period.week} type="button" aria-pressed={selected === period.week} onClick={() => { setSelected(period.week); setExpanded(undefined); }}
          className="rounded-lg border border-slate-200 bg-white p-2 text-left aria-pressed:border-blue-700 aria-pressed:bg-blue-100">
          <span className="block font-semibold">{tr('Tuần')} {period.week}</span>
          <span className="block text-xs text-slate-600">{dateLabel(period.start)}–{dateLabel(period.end)}</span>
          {NOVEMBER_DEMO_SUBJECTS.map(subject => <span key={subject} className="mt-1 flex justify-between gap-1 text-xs">
            {tr(subject)} <strong className="tabular-nums">{snapshot.kClassFor(subject).toFixed(3)}</strong>
          </span>)}
        </button>;
      })}
    </div>

    <h4 className="font-semibold">{tr('Tuần')} {week.week} · {tr('Theo dõi LU và CDC')}</h4>
    <div className="overflow-x-auto">
      <table className="min-w-full text-left text-xs">
        <thead><tr>
          {['Bài tập', 'Hạn nộp', 'GV ước lượng', 'Lý thuyết (phút)', 'K class hiện tại', 'LU lý thuyết', 'LU thực tế', 'Thực tế TB (phút)']
            .map(label => <th key={label} scope="col" className="border-b border-blue-200 px-2 py-1.5">{tr(label)}</th>)}
        </tr></thead>
        <tbody>{assignments.map(task => {
          const theory = taskTheoryMinutes(task, workmap);
          const load = workload.measure(theory, task);
          const row = stats.tasks.find(item => item.task.key === task.id);
          return <tr className="border-b border-blue-100" key={task.id}>
            <th scope="row" className="px-2 py-1.5">{tr(task.subject_id)} · {tr(task.title)}
              {task.demo?.attachment && <div><AssignmentAttachment path={task.demo.attachment} title={task.title} /></div>}
            </th>
            <td className="px-2 whitespace-nowrap">{dateLabel(task.deadline)}</td>
            <td className="px-2">{task.demo?.teacherMinutes}</td>
            <td className="px-2">{theory}</td>
            <td className="px-2">{load.kClass.toFixed(3)}</td>
            <td className="px-2">{load.theoryLU.toFixed(2)}</td>
            <td className="px-2 font-bold">{load.lu.toFixed(2)}{task.is_optional && <> · {tr('Tuỳ chọn')}</>}</td>
            <td className="px-2">{row?.avgMinutes?.toFixed(2) ?? '—'}</td>
          </tr>;
        })}</tbody>
      </table>
    </div>

    <section className="space-y-2">
      <h4 className="font-semibold">{tr('Can thiệp quá tải')}</h4>
      {overloadDates.map(date => <button key={date} type="button"
        onClick={() => setExpanded(cases.find(({ task }) => entriesByTask.get(task.id)?.some(e => e.date === date))?.task.id ?? null)}
        className="block min-h-11 w-full rounded-lg bg-rose-100 p-2 text-left font-semibold text-rose-950 hover:bg-rose-200">
        {tr('Quá tải')} · {dateLabel(date)} · {(overload.minutesByDate[date] / MINUTES_PER_LU).toFixed(2)} / {MAX_LU_PER_DAY} LU
        {' · '}{tr('Xem phương án')}
      </button>)}
      {overloadedWeek && <p className="rounded-lg bg-rose-100 p-2 font-semibold text-rose-950">
        {tr('Tải tuần vượt 25 LU')} · {(overload.minutesByWeek[week.start] / MINUTES_PER_LU).toFixed(2)} / {MAX_LU_PER_WEEK} LU
      </p>}
      {!cases.length && <p className="text-sm text-slate-600">{tr('Tuần này chưa có xung đột cần can thiệp.')}</p>}
      {cases.map(({ task, theoreticalCDC, effectiveCDC, actions }) => {
        const expanded = expandedId === task.id;
        const entries = entriesByTask.get(task.id) ?? [];
        const reduction = NOVEMBER_DEMO_REDUCTIONS[task.id];
        const alternatives = expanded ? previewExistingInterventions({ task, entries }, workload, overload,
          actions.includes('optional'), reduction?.minutes) : [];
        return <article key={task.id} className="rounded-lg border bg-white">
          <button type="button" aria-expanded={expanded} aria-controls={`intervention-${task.id}`}
            onClick={() => setExpanded(expanded ? null : task.id)}
            className="block min-h-11 w-full rounded-lg px-3 py-2 text-left font-semibold hover:bg-blue-50">
            {tr(task.subject_id)} · {tr(task.title)} · CDC {effectiveCDC.toFixed(2)}
          </button>
          <div id={`intervention-${task.id}`} hidden={!expanded} className="space-y-2 border-t p-3">
            {expanded && <>
              <CDCDetails task={task} theory={theoreticalCDC} effective={effectiveCDC}
                load={workload.measure(taskTheoryMinutes(task, workmap), task)} />
              {task.demo?.solution && !reduction && <p><strong>{tr('Đề xuất chuyên môn')}</strong> · {tr(task.demo.solution)}</p>}
              <h5 className="font-semibold">{tr('Phương án thay thế trên Workmap')}</h5>
              {alternatives.length ? <ul className="grid gap-2 sm:grid-cols-2">
                {alternatives.map(option => <li key={option.action} className="space-y-1 rounded-lg border bg-slate-50 p-2">
                  <strong>{tr(option.action === 'optional' ?
                    (task.type === 'test15' ? 'Chuyển phần ôn tập sang tuỳ chọn' : 'Chuyển thành bài tuỳ chọn') :
                    option.action === 'move' ? (task.type === 'test15' ? 'Đổi ngày ôn tập' : 'Đổi ngày làm bài') :
                    reduction?.title ?? 'Giảm phạm vi bài')}{option.action === 'scope' && reduction && <> · {reduction.minutes} {tr('phút')}</>}</strong>
                  <p className="text-xs text-slate-700">{tr('LU thực tế của lớp trước → sau')}</p>
                  <ul className="text-xs tabular-nums">{option.days.map(day => <li key={day.date}>
                    {dateLabel(day.date)} · {day.before.toFixed(2)} → {day.after.toFixed(2)} LU
                  </li>)}</ul>
                  <p className={option.resolves ? 'text-xs font-semibold text-emerald-800' : 'text-xs font-semibold text-amber-800'}>
                    {tr(option.resolves ? 'Trong ngưỡng LU sau điều chỉnh' : 'Vẫn vượt ngưỡng LU')}
                  </p>
                </li>)}
              </ul> : <p className="text-sm text-slate-600">{tr('Chưa tìm được phương án đổi lịch phù hợp.')}</p>}
            </>}
          </div>
        </article>;
      })}
    </section>
  </div>;
}
