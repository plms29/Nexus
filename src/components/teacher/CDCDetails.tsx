import { useTranslate } from '@/lib/i18n';
import type { KFactors, Task } from '@/lib/engine/types';
import type { Workload } from '@/lib/engine/workload';

export function CDCDetails({ task, theory, effective, load }: {
  task: Task & KFactors;
  theory: number;
  effective: number;
  load: ReturnType<Workload['measure']>;
}) {
  const tr = useTranslate();
  return <div className="space-y-1 text-sm">
    {task.demo && <p>{tr('GV ước lượng')} · {task.demo.teacherMinutes} {tr('phút')}</p>}
    <p><strong>{tr('LU thực tế')} {load.lu.toFixed(2)}</strong>
      {task.is_optional ? <> · {tr('Tuỳ chọn')}</> :
        <> = {tr('LU lý thuyết')} {load.theoryLU.toFixed(2)} × K class {load.kClass.toFixed(3)}</>}
    </p>
    <p>
      <strong>{tr('CDC thực tế')} {effective.toFixed(2)} {tr('điểm ưu tiên')}</strong>
      {' = '}{tr('CDC lý thuyết')} {theory.toFixed(2)}
      {' × '}K class {(task.kClass ?? 1).toFixed(3)}
      {' × '}K track {(task.kTrack ?? 1).toFixed(2)}
    </p>
    {task.demo?.conflict && <p><strong>{tr('Xung đột')}</strong> · {tr(task.demo.conflict)}</p>}
  </div>;
}
