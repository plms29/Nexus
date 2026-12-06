import clsx from 'clsx';
import { useTranslate } from '@/lib/i18n';
import { getCDCGate, type ResolvedCDCGate } from '@/lib/engine/cdc';
import { isDecomposableType } from '@/lib/engine/task-templates';
import type { KFactors, Task } from '@/lib/engine/types';
import type { Workload } from '@/lib/engine/workload';

export function CDCDetails({ task, theory, effective, load, gate }: {
  task: Task & KFactors;
  theory: number;
  effective: number;
  load: ReturnType<Workload['measure']>;
  gate?: ResolvedCDCGate;
}) {
  const tr = useTranslate();
  const resolvedGate = gate ?? getCDCGate(effective, { isAtomic: !isDecomposableType(task.type) });

  return <div className="space-y-1.5 text-sm">
    <div className="flex flex-wrap items-center gap-2">
      <span className={clsx('inline-flex items-center rounded-lg border px-2 py-0.5 text-xs font-black', resolvedGate.badgeClass)}>
        {tr('Cổng')} {resolvedGate.gate} ({resolvedGate.thresholdLabel}) · {tr(resolvedGate.name)}
      </span>
      {resolvedGate.escalatedFromGate2 && (
        <span className="text-[11px] font-semibold text-orange-800">
          ({tr('Bài liền khối chuyển từ Cổng 2 → Cổng 3')})
        </span>
      )}
    </div>
    {task.demo && <p>{tr('GV ước lượng')} · <strong>{task.demo.teacherMinutes} {tr('phút')}</strong></p>}
    <p><strong>{tr('LU thực tế')} {load.lu.toFixed(2)}</strong>
      {task.is_optional ? <> · {tr('Tuỳ chọn')}</> :
        <> = {tr('LU Bloom')} {load.theoryLU.toFixed(2)} × K<sub>class</sub> {load.kClass.toFixed(3)}</>}
    </p>
    <p>
      <strong>{tr('CDC thực tế')} {effective.toFixed(2)} {tr('điểm ưu tiên')}</strong>
      {' = '}{tr('CDC lý thuyết')} {theory.toFixed(2)}
      {' × '}K<sub>class</sub> {(task.kClass ?? 1).toFixed(3)}
      {' × '}K<sub>track</sub> {(task.kTrack ?? 1).toFixed(2)}
    </p>
    {task.demo?.lockWorkmapDate && (
      <p className="rounded-lg bg-rose-50 border border-rose-200 px-2.5 py-1 text-xs font-bold text-rose-900">
        🔒 {tr('Khóa lịch (Lock Workmap) ngày')} {task.demo.lockWorkmapDate} · {tr('Khuyến nghị các môn khác hạn chế chèn thêm deadline để bảo vệ vùng nhận thức môn trọng tâm thi đại học.')}
      </p>
    )}
    {task.demo?.protectWindow && (
      <p className="rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1 text-xs font-bold text-amber-900">
        🛡️ {tr('Bảo vệ không gian làm nhóm')}: {task.demo.protectWindow}
      </p>
    )}
    {task.demo?.conflict && <p><strong>{tr('Xung đột')}</strong> · {tr(task.demo.conflict)}</p>}
  </div>;
}
