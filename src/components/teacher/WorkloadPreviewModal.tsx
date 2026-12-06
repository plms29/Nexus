'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '@/store/useStore';
import { useWorkload } from '@/store/useWorkload';
import { useLanguage, useTranslate } from '@/lib/i18n';
import { now } from '@/lib/demo-clock';
import { normalizeClassId } from '@/lib/class-utils';
import { checkLateAssignment } from '@/lib/engine/late-assignment';
import { makeOverload } from '@/lib/engine/detector';
import { chooseIntervention, reviewSchedules, scheduleSteps, type Schedule } from '@/lib/engine/workload';
import type { SchedulableStep } from '@/lib/engine/step-scheduler';
import type { PlanContext } from '@/lib/engine/overload-solutions';
import type { Task } from '@/lib/engine/types';
import { CalibrationWarning, OptionalBadge, WorkloadFigures } from '../WorkloadFigures';
import { OverloadSolutions } from './OverloadSolutions';
import { CDCDetails } from './CDCDetails';
import { CDCGatesOverview } from './CDCGatesOverview';
import { AIGateExplanationBanner } from './AIGateExplanationBanner';
import { canTeacherEditTask } from '@/lib/teacher-permissions';

interface Props {
  task: Task;
  steps: SchedulableStep[];
  startDate: string;
  mode?: 'create' | 'edit';
  onClose: () => void;
  onConfirm: (plans: Schedule[], reason?: string) => Promise<boolean | 'missingMigration'>;
}

export function WorkloadPreviewModal({ task, steps, startDate, mode = 'create', onClose, onConfirm }: Props) {
  const tr = useTranslate();
  const lang = useLanguage(s => s.lang);
  const { tasks, workmap, schemaWarning, teacherProfile } = useStore();
  const workload = useWorkload();
  const [changes, setChanges] = useState<Record<string, Schedule>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const saveError = 'Không thể lưu thay đổi. Vui lòng thử lại.';
  const dialog = useRef<HTMLDialogElement>(null);
  const solutionPicker = useRef<HTMLSelectElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  useEffect(() => {
    if (selectedId) solutionPicker.current?.scrollIntoView({ block: 'nearest' });
  }, [selectedId]);

  const existing = useMemo(() => {
    const ids = new Set(tasks.filter(t => t.id !== task.id
      && normalizeClassId(t.class_id) === normalizeClassId(task.class_id)).map(t => t.id));
    return makeOverload(workload.projected.filter(e => ids.has(e.task_id))).minutesByDate;
  }, [workload, tasks, task.id, task.class_id]);
  const late = checkLateAssignment(startDate, changes[task.id]?.task.deadline ?? task.deadline, now(), lang, task.type);
  const pending = changes[task.id] ?? scheduleSteps(task, steps, late.earliestWorkDate, task.deadline, existing, workload);
  const plans = [pending, ...Object.values(changes).filter(p => p.task.id !== task.id)];
  const review = reviewSchedules(tasks, workmap, workload, plans);
  const needsReason = review.requiresOverride || late.isDeadlineTooTight;
  const hasLevels = (t: Task) => t.type !== 'quiz' || Array.isArray(t.questions);
  const missingLevels = review.ranked.some(r => !hasLevels(r.task));
  const canAdjustTask = (t: Task) => t.id === task.id || canTeacherEditTask(teacherProfile, t);
  const editable = review.ranked.filter(r => hasLevels(r.task) && (!schemaWarning || r.task.id === task.id) && canAdjustTask(r.task));
  const chosen = chooseIntervention(editable, selectedId, changes);
  const target = chosen?.task;
  const targetEntries = target ? review.entries.filter(e => e.task_id === target.id).sort((a, b) => a.date.localeCompare(b.date)) : [];
  const unsupportedChanges = schemaWarning && (plans.length > 1 || pending.task.is_optional);
  const dates = [...new Set(plans.flatMap(p => p.entries.map(e => e.date)))].sort();
  const apply = (plan: Schedule) => {
    if (saving || (schemaWarning && (plan.task.id !== task.id || plan.task.is_optional))) return;
    setFailure(null);
    setSelectedId(null);
    setChanges(prev => ({ ...prev, [plan.task.id]: plan }));
  };

  let context: PlanContext | undefined;
  if (target && targetEntries.length) {
    const others = review.entries.filter(e => e.task_id !== target.id);
    const background = makeOverload(others, e => workload.measure(e.minutes, review.byId.get(e.task_id)).minutes);
    const original = target.id === task.id ? task : tasks.find(t => t.id === target.id)!;
    context = {
      task: target, current: { task: target, entries: targetEntries }, workload,
      originalSteps: target.id === task.id ? steps : workmap.filter(e => e.task_id === target.id)
        .sort((a, b) => a.date.localeCompare(b.date)).map(e => ({ name: e.step_name || original.title, min: e.minutes })),
      originallyGrouped: original.isGroup,
      startDate: target.id === task.id ? late.earliestWorkDate : targetEntries[0].date,
      deadline: target.deadline, existingMinutesByDate: background.minutesByDate,
      allowScope: chosen.actions.includes('scope'), allowGroup: chosen.actions.includes('group') && !target.isGroup,
      review(candidate) {
        const trial = plans.filter(p => p.task.id !== candidate.task.id);
        if (candidate.task.id === task.id) trial.unshift(candidate);
        else trial.push(candidate);
        return reviewSchedules(tasks, workmap, workload, trial, [...review.overloadedDates, ...review.overloadedWeeks]);
      },
    };
  }

  const actionStyle = 'rounded-xl bg-blue-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50';
  async function confirm() {
    if (saving || unsupportedChanges || (needsReason && !reason.trim())) return;
    setSaving(true);
    setFailure(null);
    try {
      const result = await onConfirm(plans, needsReason ? reason.trim() : undefined);
      if (result === 'missingMigration') setFailure('Không thể đổi ngày kiểm tra. Cần áp dụng migration 20261203100000_test15.sql.');
      else if (!result) setFailure(saveError);
    } catch {
      setFailure(saveError);
    } finally {
      setSaving(false);
    }
  }

  return <dialog ref={dialog} aria-labelledby="workload-title" onCancel={event => {
    event.preventDefault();
    if (!saving) onClose();
  }} className="fixed inset-0 m-auto max-h-[90vh] w-[min(48rem,94vw)] overflow-y-auto rounded-3xl bg-white text-slate-900 shadow-xl backdrop:bg-slate-900/60">
    <header className="flex items-start justify-between gap-4 border-b p-5">
      <div><p className="text-sm text-blue-700">{tr('Xem trước Workmap')} · {task.class_id} · {tr(task.subject_id)}</p>
        <h2 id="workload-title" className="text-xl font-bold">{tr(task.title)}</h2>
        <WorkloadFigures load={workload.measure(pending.entries.reduce((sum, e) => sum + e.minutes, 0), pending.task)} />
        {pending.task.is_optional && <OptionalBadge />}
      </div>
      <button type="button" disabled={saving} onClick={onClose} className="rounded-lg border px-3 py-1">{tr('Đóng')}</button>
    </header>
    <div className="space-y-5 p-5">
      <CalibrationWarning />
      {schemaWarning && (review.requiresOverride || unsupportedChanges) && <p role="status" className="rounded-lg bg-amber-50 p-3">
        {tr('Dữ liệu hiện tại chỉ hỗ trợ điều chỉnh bài đang giao và chưa hỗ trợ bài tuỳ chọn.')}
      </p>}
      {late.reason && <p className="rounded-lg bg-amber-50 p-3">{late.reason}</p>}
      {late.isDeadlineTooTight && <button type="button" className={actionStyle} onClick={() => {
        const movedTask = { ...pending.task, deadline: late.suggestedDeadline };
        apply(movedTask.type === 'test15'
          ? scheduleSteps(movedTask, steps, late.earliestWorkDate, late.suggestedDeadline, existing, workload)
          : { ...pending, task: movedTask });
      }}>
        {task.type === 'test15' ? tr('Dời ngày kiểm tra') : tr('Dời hạn nộp')} · {late.suggestedDeadline}
      </button>}
      <section aria-label={tr('Tổng tuần')} className="flex flex-wrap gap-2">
        {Object.entries(review.minutesByWeek).sort().map(([week, minutes]) =>
          <p key={week} className={review.overloadedWeeks.includes(week) ? 'rounded-lg bg-rose-100 p-2' : 'rounded-lg bg-slate-100 p-2'}>
            {tr('Tuần bắt đầu')} {week} · <strong>{(minutes / 30).toFixed(2)} / 25 {tr('LU thực tế')}</strong>
          </p>)}
      </section>
      {review.requiresOverride && <section className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4">
        <h3 className="font-bold">{tr('Can thiệp quá tải')}</h3>
        <p className="text-sm">{tr('Quá tải · AI giải thích chỉ số CDC & năng lực lớp trước khi đề xuất phương án theo 4 Cổng')}</p>
        {chosen && (
          <AIGateExplanationBanner
            classId={chosen.task.class_id}
            subjectId={chosen.task.subject_id}
            taskTitle={chosen.task.title}
            kClass={chosen.task.kClass ?? 1}
            kTrack={chosen.task.kTrack ?? 1}
            effectiveCDC={chosen.effectiveCDC}
            gate={chosen.gate}
          />
        )}
        <CDCGatesOverview compact activeGates={review.ranked.map(r => r.gate.gate)} />
        {review.gate4Collisions.length > 0 && (
          <div role="alert" className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs font-bold text-rose-900 space-y-1">
            <p>🚨 {tr('Phát hiện ≥ 2 bài Cổng 4 (> 4.5 CDC) trùng ngày — Báo đồng thời tới các giáo viên liên quan và GVCN:')}</p>
            <ul className="list-disc pl-5 font-semibold">
              {review.gate4Collisions.map(col => (
                <li key={col.date}>
                  {col.date}: {col.tasks.map(t => `${tr(t.subject_id)} (${tr(t.title)})`).join(' · ')} — {tr('Ưu tiên lịch cố định hoặc bài đăng ký trước; lưu nhật ký nếu buộc giữ cả hai.')}
                </li>
              ))}
            </ul>
          </div>
        )}
        {review.rankingsByWeek.map(group => <div key={group.week}>
          <h4 className="text-sm font-semibold">{tr('Tuần bắt đầu')} {group.week}</h4>
          <ol className="list-decimal space-y-2 pl-6">{group.tasks.map(({ task: t, effectiveCDC, theoreticalCDC, gate }) =>
            <li key={t.id}>
              <button type="button" aria-pressed={target?.id === t.id} disabled={!editable.some(item => item.task.id === t.id)}
                onClick={() => setSelectedId(t.id)} className="min-h-11 text-left font-bold text-blue-800 underline disabled:text-slate-600">
                {tr(t.title)} · {tr(t.subject_id)}
              </button>
              <CDCDetails task={t} theory={theoreticalCDC} effective={effectiveCDC} gate={gate}
                load={workload.measure(review.entries.filter(e => e.task_id === t.id).reduce((sum, e) => sum + e.minutes, 0), t)} />
            </li>)}</ol>
        </div>)}
        {missingLevels && <p role="status" className="rounded-lg bg-white/70 p-2 text-sm">
          {tr('Một số bài trắc nghiệm chưa tải được mức độ câu hỏi nên chưa thể đề xuất cho riêng các bài đó.')}
        </p>}
        {target && <fieldset disabled={saving} className="space-y-3">
          <label className="block font-semibold">{tr('Chọn bài để điều chỉnh')}
            <select ref={solutionPicker} value={target.id} onChange={e => setSelectedId(e.target.value)} className="ml-2 max-w-full rounded border bg-white p-1">
              {editable.map(({ task: t }) => <option key={t.id} value={t.id}>{tr(t.title)} · {tr(t.subject_id)}</option>)}
            </select>
          </label>
          {chosen.actions.includes('optional') && <button type="button" className={actionStyle} disabled={schemaWarning || saving}
            onClick={() => apply({ task: { ...target, is_optional: true }, entries: targetEntries })}>
            {tr(target.demo?.optionalStudy ? 'Áp dụng · Chuyển phần ôn tập sang tuỳ chọn' : 'Áp dụng · Chuyển thành bài tuỳ chọn')}
          </button>}
          {context && <OverloadSolutions key={target.id}
            ctx={context} task={{ title: target.title, subjectId: target.subject_id, type: target.type, classId: target.class_id }}
            allowGroup={context.allowGroup} appliedGroup={target.student_groups ?? null}
            onApply={plan => {
              const essay_steps = target.essay_steps?.length ? plan.entries.map((e, i) => ({
                id: target.essay_steps?.find(s => s.stepName === e.step_name)?.id ?? String(i),
                stepName: e.step_name || target.title, minutes: e.minutes,
                note: target.essay_steps?.find(s => s.stepName === e.step_name)?.note ?? '',
              })) : target.essay_steps;
              apply({ ...plan, task: { ...plan.task, essay_steps } });
            }} />}
        </fieldset>}
      </section>}
      {Object.keys(changes).length > 0 && <section className="rounded-lg border p-3 text-sm">
        <h3 className="font-bold">{tr('Thay đổi sẽ lưu khi giao bài')}</h3>
        {Object.values(changes).map(p => <div key={p.task.id} className="mt-2 flex flex-wrap justify-between gap-2">
          <span>{tr(p.task.title)} · {p.task.deadline} {p.task.is_optional && <OptionalBadge />}</span>
          <button type="button" disabled={saving} className="text-blue-700 underline" onClick={() => setChanges(prev => {
            const next = { ...prev }; delete next[p.task.id]; return next;
          })}>{tr('Hoàn tác')}</button>
        </div>)}
      </section>}
      <section className="space-y-3">
        <h3 className="font-bold">{tr('Kế Hoạch Xếp Lịch Chi Tiết Trên Workmap')}</h3>
        {dates.map(date => <div key={date} className="rounded-xl border p-3">
          <h4 className={review.overloadedDates.includes(date) ? 'font-bold text-rose-700' : 'font-bold'}>
            {date} · {(review.minutesByDate[date] / 30).toFixed(2)} / 5 {tr('LU thực tế')}
          </h4>
          {review.entries.filter(e => e.date === date).map((e, i) => {
            const t = review.byId.get(e.task_id)!;
            return <div key={i} className="mt-2 flex flex-wrap justify-between gap-x-3 border-t pt-2">
              <span>{tr(t.title)}{e.step_name && e.step_name !== t.title && ' · ' + tr(e.step_name)} {t.teacher_name && ' · ' + t.teacher_name} {t.is_optional && <OptionalBadge />}</span>
              <WorkloadFigures load={workload.measure(e.minutes, t)} />
            </div>;
          })}
        </div>)}
      </section>
      {needsReason && <label className="block text-sm font-bold">{tr('Lý do ghi đè (bắt buộc)')}
        <input list="workload-reasons" value={reason} required onChange={e => setReason(e.target.value)} className="mt-1 block w-full rounded-lg border p-2" />
        <datalist id="workload-reasons">
          {['Bài kiểm tra trọng tâm bắt buộc theo kế hoạch bộ môn', 'Lớp học đã được chuẩn bị bài trước từ tuần trước',
            'Đã thỏa thuận và thống nhất khối lượng làm việc với học sinh'].map(option => <option key={option} value={tr(option)} />)}
        </datalist>
      </label>}
      {failure && <p role="alert" className="font-semibold text-rose-700">{tr(failure)}</p>}
      <footer className="flex justify-end">
        <button type="button" className={actionStyle} disabled={saving || unsupportedChanges || (needsReason && !reason.trim())}
          onClick={confirm}>
          {mode === 'edit'
            ? (needsReason ? tr('Xác Nhận Ghi Đè & Cập Nhật') : tr('Xác Nhận Cập Nhật'))
            : (needsReason ? tr('Xác Nhận Ghi Đè & Giao Bài') : tr('Xác Nhận Giao Bài'))}
        </button>
      </footer>
    </div>
  </dialog>;
}
