'use client';

import { useState } from 'react';
import { useStore } from '@/store/useStore';
import { useWorkload } from '@/store/useWorkload';
import { getClassRoster } from '@/lib/class-roster';
import { normalizeClassList } from '@/lib/class-utils';
import { getClassTrack } from '@/lib/engine/k-factors';
import { getSubjectKey } from '@/lib/engine/subject-group';
import type { ClassTrack } from '@/lib/engine/types';
import { saveClassTrack } from '@/lib/api';
import { useLanguage, useTranslate } from '@/lib/i18n';
import { fill } from '@/lib/i18n/translate';
import { NovemberCalibration } from './NovemberCalibration';
import { isClassSubject, NOVEMBER_DEMO_CLASS } from '@/lib/november-demo';
import { canTeacherEditClassTrack, canTeacherManageClass, canTeacherManageSubject } from '@/lib/teacher-permissions';

const tracks: Record<ClassTrack, string> = {
  'toan-ly-anh': 'Toán – Lý – Anh', 'toan-ly-hoa': 'Toán – Lý – Hóa', unweighted: 'Không phân ban',
};

export function ClassCalibrationPanel() {
  const tr = useTranslate();
  const lang = useLanguage(s => s.lang);
  const { tasks, workmap, classes, subjects, settings, reports, refreshCalibration, schemaWarning, teacherProfile } = useStore();
  const workload = useWorkload();
  const allOptions = normalizeClassList([...classes, ...Object.keys(settings), ...tasks.map(t => t.class_id), ...reports.map(r => r.class_id)]);
  const options = teacherProfile && !teacherProfile.isFullAccess
    ? allOptions.filter(c => canTeacherManageClass(teacherProfile, c))
    : allOptions;
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const classId = options.includes(selected) ? selected :
    (options.includes(NOVEMBER_DEMO_CLASS) && tasks.some(task => task.class_id === NOVEMBER_DEMO_CLASS && task.demo))
      ? NOVEMBER_DEMO_CLASS
      : options[0];
  if (!classId) return null;
  const stats = workload.statistics(classId);
  const homeroomTeacher = getClassRoster(classId)?.homeroomTeacher;
  const canEditTrack = canTeacherEditClassTrack(teacherProfile, classId);
  const subjectNames = new Map<string, string>();
  for (const subject of [...subjects, ...stats.tasks.map(r => r.task.subject)]) {
    if (isClassSubject(classId, subject)) subjectNames.set(getSubjectKey(subject), subject);
  }
  const visibleSubjects = [...subjectNames].filter(([, subject]) => canTeacherManageSubject(teacherProfile, subject));
  const subjectsToShow = visibleSubjects.length > 0 ? visibleSubjects : [...subjectNames];
  return <section className="mb-5 space-y-3 rounded-2xl border bg-white p-4 text-sm shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-lg font-bold">{tr('Hiệu chỉnh tải học tập của lớp')}</h2>
      {teacherProfile && !teacherProfile.isFullAccess && (
        <span className="rounded-lg bg-blue-50 border border-blue-200 px-2.5 py-1 text-xs font-bold text-blue-800">
          {tr('Đang lọc theo quyền tài khoản')}: {teacherProfile.name} ({teacherProfile.subjects.join(', ')})
        </span>
      )}
    </div>
    <div className="flex flex-wrap gap-4">
      <label>{tr('Lớp')} <select className="rounded border p-1" value={classId} disabled={busy} onChange={e => { setSelected(e.target.value); setFailed(false); }}>
        {options.map(c => <option key={c}>{c}</option>)}
      </select></label>
      <label>{tr('Phân ban của lớp')} <select className="rounded border p-1 disabled:opacity-60" value={getClassTrack(classId, settings)} disabled={busy || schemaWarning || !canEditTrack}
        onChange={async e => {
          const track = e.target.value as ClassTrack;
          setBusy(true); setFailed(false);
          try {
            if (await saveClassTrack(classId, track)) await refreshCalibration();
            else setFailed(true);
          } catch { setFailed(true); } finally { setBusy(false); }
        }}>
        {Object.entries(tracks).map(([id, label]) => <option key={id} value={id}>{tr(label)}</option>)}
      </select></label>
      {!canEditTrack && (
        <span className="self-center text-xs font-semibold text-slate-500">
          ({tr('Chỉ GVCN hoặc Admin được đổi phân ban lớp')})
        </span>
      )}
    </div>
    {homeroomTeacher && <p>{tr('Giáo viên chủ nhiệm')} · {homeroomTeacher}</p>}
    {classId === NOVEMBER_DEMO_CLASS && <NovemberCalibration tasks={tasks} workmap={workmap} workload={workload} />}
    {failed && <p role="alert" className="font-semibold text-rose-700">{tr('Không thể lưu thay đổi. Vui lòng thử lại.')}</p>}
    <div aria-live="polite">
      {stats.tasks.filter(r => r.shouldAlert && isClassSubject(classId, r.task.subject) && canTeacherManageSubject(teacherProfile, r.task.subject)).map(r => <p key={r.task.key} className="my-1 rounded-lg bg-amber-50 p-2 text-amber-950">
        {fill('{title} · Độ lệch {percent}%. K-class mới của môn {subject} là {factor}.', {
          title: tr(r.task.title), percent: (r.deviation! * 100).toFixed(1), subject: tr(r.task.subject),
          factor: stats.kClassFor(r.task.subject).toFixed(2),
        }, lang)}
      </p>)}
    </div>
    <details><summary className="cursor-pointer font-semibold">{tr('Hệ số theo môn và thời gian từng bài')}</summary>
      {subjectsToShow.map(([key, subject]) => {
        const factors = workload.factors({ class_id: classId, subject_id: subject });
        const rows = stats.tasks.filter(r => getSubjectKey(r.task.subject) === key);
        return <div className="mt-4 overflow-x-auto" key={key}>
          <h3 className="font-bold">{tr(subject)} · K-track {factors.kTrack.toFixed(2)} · K-class {factors.kClass.toFixed(3)}</h3>
          {rows.length > 0 && <table className="mt-2 w-full text-left text-xs">
            <thead><tr>{['Bài tập', 'Lý thuyết (phút)', 'Thực tế TB (phút)', 'MAE (phút)', 'Độ lệch (δ)', 'K riêng bài', 'K class lũy kế'].map(h =>
              <th key={h} scope="col" className="border-b p-1">{tr(h)}</th>)}</tr></thead>
            <tbody>{rows.map(({ task, avgMinutes, maeMinutes, deviation, kSession, kClassAfter }) => <tr key={task.key}>
              <th scope="row" className="p-1">{tr(task.title)}</th><td>{task.theoryMinutes || '—'}</td>
              <td>{avgMinutes?.toFixed(2) ?? '—'}</td><td>{maeMinutes?.toFixed(2) ?? '—'}</td>
              <td>{deviation === null ? '—' : (deviation * 100).toFixed(1) + '%'}</td>
              <td>{kSession?.toFixed(3) ?? '—'}</td>
              <td className="font-bold">{kClassAfter?.toFixed(3) ?? '—'}</td>
            </tr>)}</tbody>
          </table>}
        </div>;
      })}
    </details>
  </section>;
}
