'use client';

import React from 'react';
import clsx from 'clsx';
import { ShieldAlert } from 'lucide-react';
import { useTranslate } from '@/lib/i18n';
import { CDC_GATES, type CDCGateNumber } from '@/lib/engine/cdc';

interface CDCGatesOverviewProps {
  activeGates?: CDCGateNumber[];
  selectedGate?: CDCGateNumber | null;
  onSelectGate?: (gate: CDCGateNumber | null) => void;
  compact?: boolean;
}

const GATE_NUMBERS: CDCGateNumber[] = [1, 2, 3, 4];

export const CDCGatesOverview: React.FC<CDCGatesOverviewProps> = ({
  activeGates = [],
  selectedGate = null,
  onSelectGate,
  compact = false,
}) => {
  const tr = useTranslate();
  const activeSet = new Set(activeGates);

  return (
    <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-black text-slate-900 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-blue-600" />
          {tr('Hệ thống 4 Cổng Can thiệp Thích ứng theo chỉ số CDC')}
          {onSelectGate && (
            <span className="text-[11px] font-semibold text-blue-700">
              ({tr('Bấm vào từng cổng để lọc đề xuất xử lý')})
            </span>
          )}
        </h4>
        <div className="flex items-center gap-2">
          {selectedGate && onSelectGate && (
            <button
              type="button"
              onClick={() => onSelectGate(null)}
              className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[11px] font-extrabold text-blue-700 hover:bg-blue-100 cursor-pointer"
            >
              {tr('Xem tất cả 4 cổng')}
            </button>
          )}
          <span className="text-[11px] font-bold text-slate-500">
            CDC<sub>thực tế</sub> = CDC<sub>lý thuyết</sub> × K<sub>class</sub> × K<sub>track</sub>
          </span>
        </div>
      </div>

      <div className={clsx('grid gap-2.5', compact ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-4')}>
        {GATE_NUMBERS.map(num => {
          const gate = CDC_GATES[num];
          const isActive = activeSet.has(num);
          const isSelected = selectedGate === num;
          const cardClasses = clsx(
            'rounded-xl border p-3 space-y-2 text-xs text-left transition-all w-full',
            gate.panelClass,
            onSelectGate && 'cursor-pointer hover:shadow-md hover:-translate-y-0.5',
            isSelected
              ? 'ring-2 ring-indigo-600 shadow-md'
              : isActive
                ? 'ring-2 ring-blue-500/70 shadow-sm'
                : ''
          );
          const body = (
            <>
              <div className="flex items-center justify-between gap-1.5">
                <span className={clsx('px-2 py-0.5 rounded-md border font-black text-[11px]', gate.badgeClass)}>
                  {tr('Cổng')} {gate.gate} · {gate.thresholdLabel}
                </span>
                {isSelected ? (
                  <span className="px-1.5 py-0.5 rounded bg-indigo-600 text-white text-[10px] font-black">
                    {tr('Đang lọc')}
                  </span>
                ) : isActive ? (
                  <span className="px-1.5 py-0.5 rounded bg-blue-600 text-white text-[10px] font-black">
                    {tr('Đang kích hoạt')}
                  </span>
                ) : null}
              </div>
              <div className="font-extrabold text-slate-900">
                {tr(gate.name)} <span className="font-semibold text-slate-600">({tr(gate.severityLabel)})</span>
              </div>
              <p className="text-[11px] leading-relaxed opacity-90">{tr(gate.mechanism)}</p>
              <ul className="list-disc pl-4 space-y-1 text-[11px] leading-relaxed">
                {gate.branches.map((branch, idx) => (
                  <li key={idx}>{tr(branch)}</li>
                ))}
              </ul>
            </>
          );

          return onSelectGate ? (
            <button
              key={num}
              type="button"
              aria-pressed={isSelected}
              onClick={() => onSelectGate(isSelected ? null : num)}
              className={cardClasses}
            >
              {body}
            </button>
          ) : (
            <div key={num} className={cardClasses}>
              {body}
            </div>
          );
        })}
      </div>

      <details className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs">
        <summary className="cursor-pointer font-extrabold text-slate-800">
          {tr('Công thức LU, K-class (MAE), K-track & Bảng ma trận nhận thức Bloom Việt Nam')}
        </summary>
        <div className="mt-3 grid grid-cols-1 lg:grid-cols-2 gap-3 text-[11px] text-slate-700">
          <div className="space-y-1.5 rounded-lg bg-white border border-slate-200 p-3">
            <div className="font-black text-slate-900">{tr('Công thức cốt lõi')}</div>
            <p>• <strong>LU<sub>Bloom</sub></strong> = T<sub>theory</sub> (phút) / 30 (Mốc nền: 5.0 LU/ngày, 25.0 LU/tuần; phân ban 70/30: 17.5 / 7.5 LU)</p>
            <p>• <strong>LU<sub>thực tế</sub></strong> = LU<sub>Bloom</sub> × K<sub>class</sub></p>
            <p>• <strong>T<sub>actual</sub></strong> = (1/N) Σ t<sub>i</sub> · <strong>MAE</strong> = (1/N) Σ |t<sub>i</sub> − T<sub>theory</sub>| · <strong>δ</strong> = (MAE / T<sub>theory</sub>) × 100% (Cảnh báo khi δ &gt; 15%)</p>
            <p>• <strong>K<sub>session</sub><sup>(m)</sup></strong> = T<sub>actual</sub><sup>(m)</sup> / T<sub>theory</sub><sup>(m)</sup> · <strong>K<sub>class</sub><sup>(m)</sup></strong> = ((m−1)·K<sub>class</sub><sup>(m−1)</sup> + K<sub>session</sub><sup>(m)</sup>) / m</p>
            <p>• <strong>CDC<sub>lý thuyết</sub></strong> = Σ<sub>j=1..4</sub> p<sub>j</sub> · w<sub>j</sub> (p<sub>j</sub> = t<sub>j</sub> / T<sub>theory</sub>) · <strong>CDC<sub>thực tế</sub></strong> = CDC<sub>lý thuyết</sub> × K<sub>class</sub> × K<sub>track</sub></p>
          </div>
          <div className="rounded-lg bg-white border border-slate-200 p-3 overflow-x-auto">
            <div className="font-black text-slate-900 mb-1.5">{tr('Bảng ma trận nhận thức Bloom (Việt Nam)')}</div>
            <table className="w-full text-left text-[11px]">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-1 pr-2">{tr('Độ khó (j)')}</th>
                  <th className="py-1 pr-2">{tr('Thời gian ước tính')}</th>
                  <th className="py-1">{tr('CDC lý thuyết (wⱼ)')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <tr><td className="py-1 pr-2 font-bold">1. Nhận biết</td><td className="py-1 pr-2">30 – 45 giây/câu</td><td className="py-1 font-bold">1.0 CDC</td></tr>
                <tr><td className="py-1 pr-2 font-bold">2. Thông hiểu</td><td className="py-1 pr-2">1 phút – 1 phút 30 giây/câu</td><td className="py-1 font-bold">1.0 CDC</td></tr>
                <tr><td className="py-1 pr-2 font-bold">3. Vận dụng</td><td className="py-1 pr-2">2 phút 30 giây – 3 phút/câu</td><td className="py-1 font-bold">3.5 CDC</td></tr>
                <tr><td className="py-1 pr-2 font-bold">4. Vận dụng cao</td><td className="py-1 pr-2">4 phút – 5 phút/câu</td><td className="py-1 font-bold">5.0 CDC</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      </details>
    </section>
  );
};
