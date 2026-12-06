'use client';

import { useState } from 'react';
import { useStore } from '@/store/useStore';
import { taskTheoryMinutes } from '@/lib/engine/workload';
import type { Task } from '@/lib/engine/types';
import { saveTimeReport } from '@/lib/api';
import { useTranslate } from '@/lib/i18n';
import { normalizeClassId } from '@/lib/class-utils';

export function TimeReportForm({ task, elapsed }: { task: Task; elapsed?: number }) {
  const tr = useTranslate();
  const { reports, workmap, studentProfile, schemaWarning, refreshCalibration } = useStore();
  const name = studentProfile.name.trim();
  const classId = normalizeClassId(task.class_id);
  const taskReports = reports.filter(r => normalizeClassId(r.class_id) === classId && r.task_key === task.id);
  const imported = task.demo?.reportKey && reports.find(r =>
    normalizeClassId(r.class_id) === classId && r.task_key === task.demo?.reportKey && r.student_name === name);
  const previous = taskReports.find(r => r.student_name === name) || imported || undefined;
  const theory = previous?.theory_minutes ?? taskReports[0]?.theory_minutes ?? taskTheoryMinutes(task, workmap);
  const [edited, setEdited] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const suggested = state === 'saved' ? previous?.actual_minutes ?? elapsed : elapsed ?? previous?.actual_minutes;
  const value = edited ?? String(suggested ?? '');
  if (!theory) return null;
  return <form aria-label={tr('Thời gian thực làm (phút)') + ' · ' + tr(task.title)} className="my-3 flex flex-wrap items-end gap-2 rounded-xl bg-slate-50 p-3 text-sm" onSubmit={async event => {
    event.preventDefault();
    const minutes = Number(value);
    if (state === 'saving' || !name || !Number.isFinite(minutes) || minutes < 0.01 || minutes > 600) return;
    setState('saving');
    try {
      const ok = await saveTimeReport({
        class_id: classId, subject_id: task.subject_id, task_key: task.id, task_id: task.id,
        task_title: task.title, student_name: name, theory_minutes: theory, actual_minutes: minutes,
      });
      if (ok) {
        await refreshCalibration(classId);
        setEdited(null);
      }
      setState(ok ? 'saved' : 'error');
    } catch { setState('error'); }
  }}>
    <label className="font-semibold">{tr('Thời gian thực làm (phút)')}
      <input type="number" min="0.01" max="600" step="any" required value={value} disabled={state === 'saving' || schemaWarning}
        onChange={e => { setEdited(e.target.value); setState('idle'); }} className="mt-1 block w-24 rounded border bg-white p-1" />
    </label>
    <button type="submit" disabled={!name || schemaWarning || state === 'saving' || !(Number(value) >= 0.01 && Number(value) <= 600)} className="rounded-lg border bg-white px-3 py-1.5 text-blue-800 disabled:opacity-50">{tr('Lưu thời gian')}</button>
    {!name && <span>{tr('Nhập tên trong hồ sơ học sinh để lưu thời gian.')}</span>}
    {state === 'error' && <span role="alert" className="font-semibold text-rose-700">{tr('Không thể lưu thay đổi. Vui lòng thử lại.')}</span>}
    <span role="status" className="text-emerald-700">{state === 'saved' && tr('Đã lưu thời gian')}</span>
  </form>;
}
