'use client';

import { useState } from 'react';
import { format, parseISO } from 'date-fns';
import clsx from 'clsx';
import { CheckCircle2, Loader2, RotateCcw, Send, ShieldCheck, Sparkles } from 'lucide-react';
import { AssignmentAttachment } from '../AssignmentAttachment';
import { CDCDetails } from './CDCDetails';
import { CDCGatesOverview } from './CDCGatesOverview';
import { AIGateExplanationBanner } from './AIGateExplanationBanner';
import { AdaptiveLoadExampleSimulator } from './AdaptiveLoadExampleSimulator';
import { TeacherTestGeneratorModal } from './TeacherTestGeneratorModal';
import { useTranslate } from '@/lib/i18n';
import { useStore } from '@/store/useStore';
import { saveAuditLog } from '@/lib/api';
import { canTeacherEditTask } from '@/lib/teacher-permissions';
import { MAX_LU_PER_DAY, MAX_LU_PER_WEEK, MINUTES_PER_LU } from '@/lib/engine/calculator';
import { effectiveCDC, getCDCGate, rankInterventions, theoreticalCDC, type CDCGateNumber } from '@/lib/engine/cdc';
import { isDecomposableType } from '@/lib/engine/task-templates';
import { previewExistingInterventions } from '@/lib/engine/overload-solutions';
import { makeOverload } from '@/lib/engine/detector';
import { taskTheoryMinutes, type Schedule, type Workload } from '@/lib/engine/workload';
import type { Task, WorkmapEntry } from '@/lib/engine/types';
import { NOVEMBER_DEMO_CLASS, NOVEMBER_DEMO_REDUCTIONS, NOVEMBER_DEMO_SUBJECTS, NOVEMBER_DEMO_WEEKS } from '@/lib/november-demo';

const dateLabel = (date: string) => format(parseISO(date), 'dd/MM');

export function NovemberCalibration({ tasks, workmap, workload }: {
  tasks: Task[];
  workmap: WorkmapEntry[];
  workload: Workload;
}) {
  const tr = useTranslate();
  const { teacherProfile, applyIntervention } = useStore();
  const [selected, setSelected] = useState(4);
  const [selectedGate, setSelectedGate] = useState<CDCGateNumber | null>(null);
  const [expanded, setExpanded] = useState<string | null>();
  const [generatorTask, setGeneratorTask] = useState<Task | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [appliedSnapshots, setAppliedSnapshots] = useState<Record<string, { before: Schedule; label: string }>>({});
  const [sentProposals, setSentProposals] = useState<Record<string, string>>({});
  const [confirmedLocks, setConfirmedLocks] = useState<Record<string, boolean>>({});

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
    return inWeek(task.deadline) || (first ? inWeek(first) : false);
  }).sort((a, b) => (a.demo?.milestone ?? 99) - (b.demo?.milestone ?? 99) || a.deadline.localeCompare(b.deadline) || a.title.localeCompare(b.title, 'vi'));

  const allCases = rankInterventions(classTasks.filter(task => (
    Boolean(appliedSnapshots[task.id])
    || (!task.is_optional && entriesByTask.get(task.id)?.some(entry => entry.minutes > 0 && inWeek(entry.date)
      && (overloadedWeek || overloadDates.includes(entry.date))))
    || (inWeek(task.deadline) && (task.demo?.conflict || task.demo?.solution))
  )).map(task => ({ ...task, ...workload.factors(task) })));

  const cases = selectedGate
    ? allCases.filter(c => c.gate.gate === selectedGate)
    : allCases;
  const expandedId = expanded === undefined ? cases[0]?.task.id : expanded;
  const activeGates = allCases.map(c => c.gate.gate);

  const handleApplyOption = async (task: Task, currentEntries: WorkmapEntry[], plan: Schedule, label: string) => {
    const key = `${task.id}:${label}`;
    setBusyKey(key);
    setActionError(null);
    const ok = await applyIntervention(plan, `[CDC Intervention] ${label}`);
    setBusyKey(null);
    if (!ok) {
      setActionError(tr('Không thể lưu điều chỉnh lên cơ sở dữ liệu. Vui lòng thử lại.'));
      return;
    }
    setAppliedSnapshots(prev => ({
      ...prev,
      [task.id]: prev[task.id] ?? { before: { task, entries: currentEntries }, label },
    }));
  };

  const handleUndoOption = async (taskId: string) => {
    const snapshot = appliedSnapshots[taskId];
    if (!snapshot) return;
    setBusyKey(`undo:${taskId}`);
    setActionError(null);
    const ok = await applyIntervention(snapshot.before, '[CDC Intervention] Hoàn tác điều chỉnh');
    setBusyKey(null);
    if (!ok) {
      setActionError(tr('Không thể hoàn tác trên cơ sở dữ liệu. Vui lòng thử lại.'));
      return;
    }
    setAppliedSnapshots(prev => {
      const next = { ...prev };
      delete next[taskId];
      return next;
    });
  };

  const handleSendProposal = async (task: Task, label: string) => {
    const key = `propose:${task.id}:${label}`;
    setBusyKey(key);
    setActionError(null);
    await saveAuditLog({
      task_id: task.id,
      task_title: task.title,
      class_id: task.class_id,
      subject_id: task.subject_id,
      deadline: task.deadline,
      reason: `[Đề xuất liên môn gửi GV ${task.subject_id}] ${label}`,
      severity: 'soft',
      excess_minutes: 0,
    });
    setBusyKey(null);
    setSentProposals(prev => ({ ...prev, [task.id]: label }));
  };

  return <div className="space-y-4 rounded-xl border border-blue-100 bg-blue-50/50 p-3.5">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h3 className="font-bold text-slate-900">{tr('K class hiện tại')} · {NOVEMBER_DEMO_CLASS}</h3>
      <p className="text-xs font-semibold text-slate-600">
        {tr('Timeline thực nghiệm')} · 10/11–05/12/2026 ({demoTasks.length} {tr('mốc sự kiện')})
      </p>
    </div>
    <dl className="flex flex-wrap gap-x-5 gap-y-1">
      {NOVEMBER_DEMO_SUBJECTS.map(subject => <div className="flex gap-2" key={subject}>
        <dt>{tr(subject)}</dt><dd className="font-bold tabular-nums text-blue-900">{latest.kClassFor(subject).toFixed(3)}</dd>
      </div>)}
    </dl>

    <div className="grid grid-cols-2 gap-2 lg:grid-cols-4" aria-label={tr('K class lũy kế theo tuần')}>
      {NOVEMBER_DEMO_WEEKS.map(period => {
        const snapshot = workload.statistics(NOVEMBER_DEMO_CLASS, period.end);
        const phaseLabel = period.week <= 2 ? tr('Giai đoạn 1 · Thu thập K') : tr('Giai đoạn 2 · Can thiệp CDC');
        return <button key={period.week} type="button" aria-pressed={selected === period.week} onClick={() => { setSelected(period.week); setSelectedGate(null); setExpanded(undefined); }}
          className="rounded-lg border border-slate-200 bg-white p-2.5 text-left aria-pressed:border-blue-700 aria-pressed:bg-blue-100 cursor-pointer transition-colors">
          <span className="block font-bold text-slate-900">{tr('Tuần')} {period.week}</span>
          <span className="block text-[11px] text-slate-600">{dateLabel(period.start)}–{dateLabel(period.end)}</span>
          <span className="block text-[10px] font-bold text-blue-700 mt-0.5">{phaseLabel}</span>
          {NOVEMBER_DEMO_SUBJECTS.map(subject => <span key={subject} className="mt-1 flex justify-between gap-1 text-xs">
            {tr(subject)} <strong className="tabular-nums">{snapshot.kClassFor(subject).toFixed(3)}</strong>
          </span>)}
        </button>;
      })}
    </div>

    {overloadDates.length > 0 && (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-300 bg-rose-100/95 px-3.5 py-2.5 text-xs text-rose-950 shadow-2xs">
        <div className="font-extrabold">
          🚨 {tr('Phát hiện ngày quá tải tuần')} {week.week}:{' '}
          {overloadDates.map(date => `${dateLabel(date)} (${(overload.minutesByDate[date] / MINUTES_PER_LU).toFixed(2)} / ${MAX_LU_PER_DAY} LU)`).join(', ')}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const firstDate = overloadDates[0];
              const target = cases.find(({ task }) => entriesByTask.get(task.id)?.some(e => e.date === firstDate))?.task.id ?? cases[0]?.task.id ?? null;
              setExpanded(target);
              document.getElementById('cdc-interventions-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
            className="rounded-lg bg-rose-600 hover:bg-rose-700 px-2.5 py-1.5 text-[11px] font-extrabold text-white cursor-pointer"
          >
            {tr('Xem & Xử lý ngay ↓')}
          </button>
          <button
            type="button"
            onClick={() => document.getElementById('adaptive-load-example-ii4')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            className="rounded-lg border border-rose-300 bg-white hover:bg-rose-50 px-2.5 py-1.5 text-[11px] font-extrabold text-rose-900 cursor-pointer"
          >
            {tr('Ví dụ II.4 ↓')}
          </button>
        </div>
      </div>
    )}

    <h4 className="font-bold text-slate-900">
      {tr('Tuần')} {week.week} · {week.week <= 2 ? tr('Thu thập dữ liệu K-class (không có tranh chấp)') : tr('Theo dõi LU, CDC và Can thiệp 4 Cổng')}
    </h4>
    <div className="overflow-x-auto rounded-xl border border-blue-200/70 bg-white">
      <table className="min-w-full text-left text-xs">
        <thead className="bg-blue-50/70 text-slate-700"><tr>
          {['#', 'Bài tập', 'Hạn nộp', 'GV ước lượng', 'T lý thuyết (phút)', 'K riêng bài', 'K class lũy kế', 'LU Bloom', 'LU thực tế', 'Thực tế TB', 'CDC / Cổng']
            .map(label => <th key={label} scope="col" className="border-b border-blue-200 px-2 py-2 whitespace-nowrap">{tr(label)}</th>)}
        </tr></thead>
        <tbody>{assignments.map(task => {
          const theory = taskTheoryMinutes(task, workmap);
          const load = workload.measure(theory, task);
          const factors = workload.factors(task);
          const row = stats.tasks.find(item => item.task.key === task.id);
          const thCdc = theoreticalCDC(task.type, task.questions, {
            bloomBreakdown: task.demo?.bloomBreakdown,
            theoreticalCDCOverride: task.demo?.theoreticalCDC,
          });
          const effCdc = effectiveCDC(thCdc, factors);
          const gate = getCDCGate(effCdc, { isAtomic: !isDecomposableType(task.type) });

          return <tr className="border-b border-blue-100 last:border-b-0" key={task.id}>
            <td className="px-2 py-1.5 font-bold text-slate-500">{task.demo?.milestone ?? '—'}</td>
            <th scope="row" className="px-2 py-1.5 font-semibold text-slate-900">
              {tr(task.subject_id)} · {tr(task.title)}
              <div className="flex flex-wrap items-center gap-2 mt-0.5">
                {task.demo?.attachment && <AssignmentAttachment path={task.demo.attachment} title={task.title} />}
                {task.type === 'test15' && (
                  <button
                    type="button"
                    onClick={() => setGeneratorTask(task)}
                    className="inline-flex items-center gap-1 text-[11px] font-extrabold text-indigo-700 hover:text-indigo-900 underline cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" /> {tr('Tạo đề kiểm tra (AI)')}
                  </button>
                )}
              </div>
            </th>
            <td className="px-2 whitespace-nowrap">{dateLabel(task.deadline)}</td>
            <td className="px-2 tabular-nums">{task.demo?.teacherMinutes}</td>
            <td className="px-2 tabular-nums">{theory}</td>
            <td className="px-2 tabular-nums">{row?.kSession?.toFixed(3) ?? '—'}</td>
            <td className="px-2 tabular-nums font-semibold">{(row?.kClassAfter ?? load.kClass).toFixed(3)}</td>
            <td className="px-2 tabular-nums">{load.theoryLU.toFixed(2)}</td>
            <td className="px-2 tabular-nums font-bold">{load.lu.toFixed(2)}{task.is_optional && <> · {tr('Tuỳ chọn')}</>}</td>
            <td className="px-2 tabular-nums">{row?.avgMinutes?.toFixed(2) ?? '—'}</td>
            <td className="px-2 whitespace-nowrap">
              <span className={clsx('inline-block rounded-md border px-1.5 py-0.5 text-[10px] font-black tabular-nums', gate.badgeClass)}>
                {effCdc.toFixed(2)} · C{gate.gate}
              </span>
            </td>
          </tr>;
        })}</tbody>
      </table>
    </div>

    <CDCGatesOverview
      activeGates={activeGates}
      selectedGate={selectedGate}
      onSelectGate={gate => {
        setSelectedGate(gate);
        setExpanded(undefined);
      }}
    />

    <section id="cdc-interventions-section" className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {overloadDates.length > 0 && (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-300 bg-rose-100/95 px-3.5 py-2.5 text-xs text-rose-950 shadow-2xs">
        <div className="font-extrabold">
          🚨 {tr('Phát hiện ngày quá tải tuần')} {week.week}:{' '}
          {overloadDates.map(date => `${dateLabel(date)} (${(overload.minutesByDate[date] / MINUTES_PER_LU).toFixed(2)} / ${MAX_LU_PER_DAY} LU)`).join(', ')}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const firstDate = overloadDates[0];
              const target = cases.find(({ task }) => entriesByTask.get(task.id)?.some(e => e.date === firstDate))?.task.id ?? cases[0]?.task.id ?? null;
              setExpanded(target);
              document.getElementById('cdc-interventions-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
            className="rounded-lg bg-rose-600 hover:bg-rose-700 px-2.5 py-1.5 text-[11px] font-extrabold text-white cursor-pointer"
          >
            {tr('Xem & Xử lý ngay ↓')}
          </button>
          <button
            type="button"
            onClick={() => document.getElementById('adaptive-load-example-ii4')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            className="rounded-lg border border-rose-300 bg-white hover:bg-rose-50 px-2.5 py-1.5 text-[11px] font-extrabold text-rose-900 cursor-pointer"
          >
            {tr('Ví dụ II.4 ↓')}
          </button>
        </div>
      </div>
    )}

    <h4 className="font-bold text-slate-900">{tr('Can thiệp quá tải & Xử lý đề xuất theo quyền giáo viên')}</h4>
        {teacherProfile && (
          <span className="text-[11px] font-bold text-slate-600">
            {teacherProfile.isFullAccess
              ? tr('Tài khoản điều phối: có thể phê duyệt áp dụng trực tiếp cho mọi môn')
              : `${tr('Tài khoản bộ môn')} (${teacherProfile.subjects.join(', ')}): ${tr('áp dụng trực tiếp môn phụ trách, gửi đề xuất cho môn khác')}`}
          </span>
        )}
      </div>

      {actionError && (
        <p role="alert" className="rounded-lg bg-rose-50 border border-rose-200 p-2.5 text-xs font-bold text-rose-700">
          {actionError}
        </p>
      )}

      {overloadDates.map(date => <button key={date} type="button"
        onClick={() => setExpanded(cases.find(({ task }) => entriesByTask.get(task.id)?.some(e => e.date === date))?.task.id ?? null)}
        className="block min-h-11 w-full rounded-lg bg-rose-100 p-2.5 text-left font-bold text-rose-950 hover:bg-rose-200 cursor-pointer">
        🚨 {tr('Quá tải')} · {dateLabel(date)} · {(overload.minutesByDate[date] / MINUTES_PER_LU).toFixed(2)} / {MAX_LU_PER_DAY} LU
        {' · '}{tr('Bấm để xem & áp dụng phương án xử lý')}
      </button>)}
      {!overloadDates.length && week.week >= 3 && Object.keys(appliedSnapshots).length > 0 && (
        <p className="rounded-lg bg-emerald-100 border border-emerald-200 p-2.5 text-xs font-bold text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {tr('Tất cả các ngày trong tuần đã về ngưỡng an toàn (≤ 5.0 LU/ngày) sau khi áp dụng đề xuất can thiệp!')}
        </p>
      )}
      {overloadedWeek && <p className="rounded-lg bg-rose-100 p-2 font-semibold text-rose-950">
        {tr('Tải tuần vượt 25 LU')} · {(overload.minutesByWeek[week.start] / MINUTES_PER_LU).toFixed(2)} / {MAX_LU_PER_WEEK} LU
      </p>}
      {!cases.length && <p className="text-sm text-slate-600">
        {selectedGate
          ? `${tr('Không có nhiệm vụ nào thuộc Cổng')} ${selectedGate} ${tr('trong tuần')} ${week.week}.`
          : tr('Tuần này ở Giai đoạn 1 (thu thập dữ liệu K-class), chưa có xung đột cần can thiệp.')}
      </p>}
      {cases.map(({ task, theoreticalCDC: thCdc, effectiveCDC: effCdc, gate, actions }) => {
        const isExpanded = expandedId === task.id;
        const entries = entriesByTask.get(task.id) ?? [];
        const reduction = NOVEMBER_DEMO_REDUCTIONS[task.id];
        const alternatives = isExpanded ? previewExistingInterventions({ task, entries }, workload, overload,
          actions.includes('optional'), reduction?.minutes) : [];
        const canEdit = canTeacherEditTask(teacherProfile, task);
        const applied = appliedSnapshots[task.id];
        const sentProposal = sentProposals[task.id];
        const isLockedConfirmed = Boolean(confirmedLocks[task.id]);

        return <article key={task.id} className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-2xs">
          <button type="button" aria-expanded={isExpanded} aria-controls={`intervention-${task.id}`}
            onClick={() => setExpanded(isExpanded ? null : task.id)}
            className="flex min-h-11 w-full flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-left font-semibold hover:bg-blue-50 cursor-pointer">
            <span className="flex flex-wrap items-center gap-1.5">
              <span>
                {task.demo?.milestone ? `#${task.demo.milestone} · ` : ''}
                {tr(task.subject_id)} · {tr(task.title)} ({tr('Hạn')} {dateLabel(task.deadline)})
              </span>
              {applied && (
                <span className="rounded-md bg-emerald-100 text-emerald-800 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-black">
                  ✓ {tr('Đã áp dụng')}
                </span>
              )}
              {sentProposal && !applied && (
                <span className="rounded-md bg-indigo-100 text-indigo-800 border border-indigo-200 px-1.5 py-0.5 text-[10px] font-black">
                  📨 {tr('Đã gửi đề xuất')}
                </span>
              )}
            </span>
            <span className={clsx('rounded-lg border px-2 py-0.5 text-xs font-black tabular-nums', gate.badgeClass)}>
              CDC {effCdc.toFixed(2)} · {tr('Cổng')} {gate.gate} ({gate.thresholdLabel})
            </span>
          </button>
          <div id={`intervention-${task.id}`} hidden={!isExpanded} className="space-y-3 border-t p-3.5">
            {isExpanded && <>
              <AIGateExplanationBanner
                classId={task.class_id}
                subjectId={task.subject_id}
                taskTitle={task.title}
                kClass={task.kClass ?? 1}
                kTrack={task.kTrack ?? 1}
                effectiveCDC={effCdc}
                gate={gate}
              />
              <CDCDetails task={task} theory={thCdc} effective={effCdc} gate={gate}
                load={workload.measure(taskTheoryMinutes(task, workmap), task)} />
              {task.demo?.solution && (
                <p className="rounded-lg bg-blue-50/70 border border-blue-200/70 p-2.5 text-xs text-blue-950">
                  <strong>💡 {tr('Giải pháp AI đề xuất')}:</strong> {tr(task.demo.solution)}
                </p>
              )}
              {task.demo?.aiSummary && (
                <div className="rounded-lg bg-indigo-50/70 border border-indigo-200 p-3 text-xs space-y-1.5 text-indigo-950">
                  <div className="font-black">✨ {tr('Tóm tắt lý thuyết AI tổng hợp')}:</div>
                  <p className="whitespace-pre-line leading-relaxed">{task.demo.aiSummary}</p>
                </div>
              )}
              {task.demo?.aiSampleQuestions && task.demo.aiSampleQuestions.length > 0 && (
                <details className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs">
                  <summary className="cursor-pointer font-extrabold text-slate-800">
                    📝 {tr('Xem trước câu hỏi Mini-Quiz / Mini-Test AI sinh ra')} ({task.demo.aiSampleQuestions.length} {tr('câu tiêu biểu')})
                  </summary>
                  <div className="mt-2 space-y-2">
                    {task.demo.aiSampleQuestions.map((item, idx) => (
                      <div key={idx} className="rounded-lg bg-white border border-slate-200 p-2.5 space-y-1">
                        <p className="font-bold text-slate-900">{item.q}</p>
                        {item.options && item.options.length > 0 && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-[11px] text-slate-700">
                            {item.options.map((opt, optIdx) => <span key={optIdx}>{opt}</span>)}
                          </div>
                        )}
                        {item.answer && <p className="text-[11px] font-bold text-emerald-700">✓ {tr('Đáp án')}: {item.answer}</p>}
                      </div>
                    ))}
                  </div>
                </details>
              )}

              {applied && (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-emerald-900 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    {tr('Đã áp dụng lên Workmap')}: <strong>{tr(applied.label)}</strong>
                  </span>
                  <button
                    type="button"
                    disabled={busyKey === `undo:${task.id}`}
                    onClick={() => void handleUndoOption(task.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 font-extrabold text-emerald-800 hover:bg-emerald-100 cursor-pointer disabled:opacity-50"
                  >
                    {busyKey === `undo:${task.id}` ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
                    {tr('Hoàn tác')}
                  </button>
                </div>
              )}

              {sentProposal && !applied && (
                <div className="rounded-xl bg-indigo-50 border border-indigo-200 p-3 text-xs font-semibold text-indigo-950">
                  📨 {tr('Đã gửi đề xuất')} <strong>“{tr(sentProposal)}”</strong> {tr('tới giáo viên bộ môn')} <strong>{tr(task.subject_id)}</strong>.{' '}
                  {tr('Hãy đăng nhập bằng tài khoản GV môn này (hoặc tài khoản GV điều phối) để phê duyệt áp dụng trực tiếp.')}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                {task.type === 'test15' && (
                  <button
                    type="button"
                    onClick={() => setGeneratorTask(task)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-3.5 py-2 text-xs font-extrabold text-white shadow-sm cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {tr('Tạo đề kiểm tra với AI')} ({tr(task.subject_id)})
                  </button>
                )}

                {gate.gate === 4 && (
                  <button
                    type="button"
                    onClick={() => setConfirmedLocks(prev => ({ ...prev, [task.id]: !prev[task.id] }))}
                    className={clsx(
                      'inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold border cursor-pointer transition-colors',
                      isLockedConfirmed
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-rose-50 hover:bg-rose-100 text-rose-900 border-rose-300'
                    )}
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    {isLockedConfirmed
                      ? tr('Đã xác nhận bảo vệ & giữ nguyên bài trọng tâm')
                      : task.demo?.lockWorkmapDate
                        ? `${tr('Xác nhận Lock Workmap ngày')} ${task.demo.lockWorkmapDate}`
                        : tr('Xác nhận giữ nguyên bài Cổng 4')}
                  </button>
                )}
              </div>

              <h5 className="font-semibold text-xs uppercase tracking-wider text-slate-600">{tr('Phương án xử lý trên Workmap')}</h5>
              {alternatives.length ? <ul className="grid gap-2.5 sm:grid-cols-2">
                {alternatives.map(option => {
                  const optionTitle = option.action === 'optional'
                    ? (task.type === 'test15' ? 'Chuyển phần ôn tập sang tuỳ chọn' : 'Chuyển thành bài tuỳ chọn')
                    : option.action === 'move'
                      ? (task.type === 'test15' ? 'Đổi ngày ôn tập' : 'Đổi ngày làm bài')
                      : (reduction?.title ?? 'Giảm phạm vi bài');
                  const isApplying = busyKey === `${task.id}:${optionTitle}`;
                  const isProposing = busyKey === `propose:${task.id}:${optionTitle}`;

                  return <li key={option.action} className="flex flex-col justify-between gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                    <div className="space-y-1">
                      <strong className="text-slate-900">
                        {tr(optionTitle)}
                        {option.action === 'scope' && reduction && <> · {reduction.minutes} {tr('phút')}</>}
                      </strong>
                      <p className="text-slate-700">{tr('LU thực tế của lớp trước → sau')}</p>
                      <ul className="tabular-nums font-semibold text-slate-800">{option.days.map(day => <li key={day.date}>
                        {dateLabel(day.date)} · {day.before.toFixed(2)} → {day.after.toFixed(2)} LU
                      </li>)}</ul>
                      <p className={option.resolves ? 'font-bold text-emerald-800' : 'font-bold text-amber-800'}>
                        {tr(option.resolves ? '✓ Trong ngưỡng LU sau điều chỉnh' : 'Vẫn vượt ngưỡng LU (cần kết hợp thêm phương án khác)')}
                      </p>
                    </div>

                    {canEdit ? (
                      <button
                        type="button"
                        disabled={Boolean(busyKey)}
                        onClick={() => void handleApplyOption(task, entries, option.schedule, optionTitle)}
                        className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 px-3 py-2 text-xs font-extrabold text-white shadow-xs transition-colors cursor-pointer disabled:opacity-60"
                      >
                        {isApplying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                        {isApplying ? tr('Đang áp dụng...') : tr('Phê duyệt & Áp dụng lên Workmap')}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={Boolean(busyKey)}
                        onClick={() => void handleSendProposal(task, optionTitle)}
                        className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 px-3 py-2 text-xs font-extrabold text-indigo-800 transition-colors cursor-pointer disabled:opacity-60"
                      >
                        {isProposing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                        {isProposing ? tr('Đang gửi đề xuất...') : `${tr('Gửi đề xuất tới GV')} ${tr(task.subject_id)}`}
                      </button>
                    )}
                  </li>;
                })}
              </ul> : <p className="text-xs text-slate-600">
                {applied
                  ? tr('Nhiệm vụ này đã được tối ưu trên Workmap.')
                  : gate.gate === 4
                    ? tr('Nhiệm vụ thuộc Cổng 4 (Bảo vệ vùng nhận thức trọng tâm): ưu tiên giữ nguyên và giảm tải ở các bài Cổng 1–3 trùng ngày.')
                    : tr('Chưa tìm được phương án đổi lịch phù hợp (ưu tiên giữ nguyên hoặc giảm tải ở bài CDC thấp hơn).')}
              </p>}
            </>}
          </div>
        </article>;
      })}
    </section>

    <div id="adaptive-load-example-ii4">
      <AdaptiveLoadExampleSimulator
        occupiedDates={[...new Set(workmap.filter(e => classIds.has(e.task_id)).map(e => e.date))]}
      />
    </div>

    {generatorTask && (
      <TeacherTestGeneratorModal
        isOpen={Boolean(generatorTask)}
        onClose={() => setGeneratorTask(null)}
        taskId={generatorTask.id}
        subjectId={generatorTask.subject_id}
        classId={generatorTask.class_id}
        title={generatorTask.title}
        testDate={generatorTask.deadline}
      />
    )}
  </div>;
}
