'use client';

import { useTranslate } from '@/lib/i18n';
import { MAX_LU_PER_WEEK } from '@/lib/engine/calculator';
import { exceedsLoadCap } from '@/lib/engine/detector';
import type { Workload } from '@/lib/engine/workload';
import { useStore } from '@/store/useStore';

export function WorkloadFigures({ load }: { load: ReturnType<Workload['measure']> }) {
  const tr = useTranslate();
  return <span className="inline-flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs">
    <strong>{load.lu.toFixed(2)} {tr('LU thực tế')}</strong>
    <span>{load.theoryLU.toFixed(2)} {tr('LU lý thuyết')}</span>
    <span>K-track {load.kTrack.toFixed(2)} · K-class {load.kClass.toFixed(2)}</span>
  </span>;
}

export function WeeklyLoad({ lu }: { lu: number }) {
  const tr = useTranslate();
  const over = exceedsLoadCap(lu, MAX_LU_PER_WEEK);
  return <p className={over ? 'text-xs font-bold text-rose-700' : 'text-xs text-slate-600'}>
    {tr(over ? 'Tải tuần vượt 25 LU' : 'Tổng tuần')} · {lu.toFixed(2)} / {MAX_LU_PER_WEEK} LU
  </p>;
}

export function OptionalBadge() {
  const tr = useTranslate();
  return <span className="inline-block rounded bg-violet-100 px-2 py-0.5 text-xs font-semibold text-violet-900">{tr('Tuỳ chọn')}</span>;
}

export function CalibrationWarning() {
  const warning = useStore(s => s.schemaWarning);
  const tr = useTranslate();
  return warning ? <p role="status" className="mb-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
    {tr('Dữ liệu hiệu chỉnh chưa sẵn sàng. Hệ thống dùng hệ số mặc định cho dữ liệu còn thiếu.')}
  </p> : null;
}
