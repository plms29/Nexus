'use client';

import React, { useMemo, useState } from 'react';
import { addDays, format, parseISO } from 'date-fns';
import clsx from 'clsx';
import { Bot, Calendar, CheckCircle2, RotateCcw, Shuffle, Sparkles } from 'lucide-react';
import { useTranslate } from '@/lib/i18n';
import { getCDCGate, theoreticalCDCFromBloom } from '@/lib/engine/cdc';
import { MAX_LU_PER_DAY } from '@/lib/engine/calculator';
import type { WorkmapEntry } from '@/lib/engine/types';

interface SimulatedTask {
  id: 'van' | 'anh' | 'toan';
  subject: string;
  title: string;
  details: string;
  theoryMinutes: number;
  kClass: number;
  kTrack: number;
  theoreticalCDC: number;
  effectiveCDC: number;
  initialLU: number;
  optimizedLU: number;
  proposalTitle: string;
  proposalDetail: string;
  aiExplanation: string;
  isAtomic: boolean;
}

const II4_SCENARIO_TASKS: SimulatedTask[] = [
  {
    id: 'van',
    subject: 'Ngữ văn',
    title: 'Soạn Truyền kì mạn lục',
    details: '6 câu nhận biết – thông hiểu, 1 câu vận dụng, chép tay ~35 phút · T_lý thuyết = 45 phút',
    theoryMinutes: 45,
    kClass: 1.0,
    kTrack: 0.8,
    theoreticalCDC: Number(theoreticalCDCFromBloom({ l1: 42, l3: 3 }).toFixed(2)), // 1.17
    effectiveCDC: 0.94,
    initialLU: 1.5,
    optimizedLU: 1.0,
    proposalTitle: 'Đổi chép tay thành Mini-Quiz 10–15 câu NB–TH',
    proposalDetail: 'Thay phần chép tay lý thuyết bằng Quiz 10–15 câu NB–TH trên hệ thống, giữ nguyên đọc văn bản và 1 câu Vận dụng.',
    aiExplanation:
      'Phần lớn thời lượng bài soạn đang rơi vào thao tác chép tay cơ học ở mức Nhận biết – Thông hiểu (CDC thực tế = 0.94, Cổng 1). Chuyển phần ghi nhớ sang Mini-Quiz giúp giữ trọn chiều sâu đọc hiểu văn bản và câu Vận dụng của thầy/cô, đồng thời tiết kiệm 0.50 LU (15 phút) cho học sinh.',
    isAtomic: false,
  },
  {
    id: 'anh',
    subject: 'Tiếng Anh',
    title: 'Ôn tập chuẩn bị kiểm tra 15 phút',
    details: 'Tự luyện từ vựng & cấu trúc câu trước giờ kiểm tra · T_lý thuyết = 45 phút',
    theoryMinutes: 45,
    kClass: 0.63,
    kTrack: 1.0,
    theoreticalCDC: 1.2,
    effectiveCDC: 0.91,
    initialLU: 1.0,
    optimizedLU: 0.0,
    proposalTitle: 'Chuyển sang bài tự luyện Optional LU',
    proposalDetail: 'Gán nhãn Optional LU để học sinh chủ động tự luyện theo nhu cầu, không tính vào tải bắt buộc của ngày.',
    aiExplanation:
      'Chỉ số K_class = 0.63 phản ánh nền tảng Tiếng Anh của lớp 12/22 đã rất vững (đúng bản chất lớp chuyên Anh). Vì mức tổn thất sư phạm thấp (CDC = 0.91, Cổng 1), chuyển sang Optional LU giúp học sinh tự ôn linh hoạt theo nhu cầu chứ không bắt buộc, tạo thêm quỹ thời gian cho các bài tập lớp đang cần đào sâu hơn.',
    isAtomic: true,
  },
  {
    id: 'toan',
    subject: 'Toán',
    title: 'Chuyên đề Oxyz',
    details: '10 câu NB–TH (15p), 4 câu Đúng/Sai VD (20p), 3 câu tự luận VDC (30p) · T_lý thuyết = 65 phút',
    theoryMinutes: 65,
    kClass: 1.2,
    kTrack: 1.2,
    theoreticalCDC: Number(theoreticalCDCFromBloom({ l1: 15, l3: 20, l4: 30 }).toFixed(2)), // 3.62
    effectiveCDC: 5.21,
    initialLU: 2.6,
    optimizedLU: 2.3,
    proposalTitle: 'Bảo vệ 4 câu Đúng/Sai + 3 câu VDC, rút gọn khởi động',
    proposalDetail: 'Bảo vệ trọn vẹn 4 câu Đúng/Sai Vận dụng và 3 câu tự luận Vận dụng cao; chỉ gợi ý rút 10 câu NB–TH khởi động xuống 4–5 câu.',
    aiExplanation:
      'Toán là môn trọng tâm thi đại học của lớp (tổ hợp khối A1, K_track = 1.20), đồng thời K_class = 1.20 cho thấy lớp 12/22 còn đang cần tập trung cải thiện ở chuyên đề Oxyz. Với CDC thực tế = 5.21 (Cổng 4 — vùng nhận thức trọng tâm), hệ thống bảo vệ nguyên vẹn toàn bộ câu Đúng/Sai và Tự luận cốt lõi, chỉ gợi ý tinh gọn phần khởi động lặp dạng.',
    isAtomic: true,
  },
];

const WEEKDAY_VI = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];

function formatFullDateVi(ymd: string): string {
  try {
    const d = parseISO(ymd);
    return `${WEEKDAY_VI[d.getDay()]}, ${format(d, 'dd/MM/yyyy')}`;
  } catch {
    return ymd;
  }
}

interface Props {
  occupiedDates: readonly string[];
}

export const AdaptiveLoadExampleSimulator: React.FC<Props> = ({ occupiedDates }) => {
  const tr = useTranslate();

  // Tìm các ngày trống hoàn toàn (không trùng bất kỳ lịch nào của lớp 12/22)
  const emptyDates = useMemo(() => {
    const busy = new Set(occupiedDates);
    const candidates: string[] = [];
    // Ưu tiên các ngày trống quanh giai đoạn học kỳ lớp 12/22 (06/12–15/12 và ngày trống trong tháng 11)
    for (let i = 0; i < 10; i++) {
      const ymd = format(addDays(parseISO('2026-12-06'), i), 'yyyy-MM-dd');
      if (!busy.has(ymd)) candidates.push(ymd);
    }
    for (let i = 0; i < 20; i++) {
      const ymd = format(addDays(parseISO('2026-11-10'), i), 'yyyy-MM-dd');
      if (!busy.has(ymd)) candidates.push(ymd);
    }
    return candidates.length > 0 ? candidates : ['2026-12-08'];
  }, [occupiedDates]);

  const [dateIdx, setDateIdx] = useState(0);
  const [approved, setApproved] = useState<Record<SimulatedTask['id'], boolean>>({
    van: false,
    anh: false,
    toan: false,
  });

  const sampleDate = emptyDates[dateIdx % emptyDates.length];
  const currentTotalLU = II4_SCENARIO_TASKS.reduce(
    (sum, item) => sum + (approved[item.id] ? item.optimizedLU : item.initialLU),
    0
  );
  const initialTotalLU = II4_SCENARIO_TASKS.reduce((sum, item) => sum + item.initialLU, 0);
  const savedLU = Math.max(0, initialTotalLU - currentTotalLU);
  const savedMinutes = Math.round(savedLU * 30);
  const isOverloaded = currentTotalLU >= MAX_LU_PER_DAY - 1e-9;
  const allApproved = II4_SCENARIO_TASKS.every(t => approved[t.id]);

  const toggleTask = (id: SimulatedTask['id']) => {
    setApproved(prev => ({ ...prev, [id]: !prev[id] }));
  };

  const applyAll = () => setApproved({ van: true, anh: true, toan: true });
  const resetAll = () => setApproved({ van: false, anh: false, toan: false });

  const pickRandomEmptyDate = () => {
    if (emptyDates.length <= 1) return;
    let next = (dateIdx + 1) % emptyDates.length;
    if (emptyDates.length > 2) {
      const rand = Math.floor(Math.random() * emptyDates.length);
      next = rand === dateIdx ? (dateIdx + 1) % emptyDates.length : rand;
    }
    setDateIdx(next);
  };

  return (
    <section className="rounded-2xl border border-indigo-200 bg-white p-4 space-y-4 shadow-sm">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 text-indigo-800 border border-indigo-200 px-2.5 py-0.5 text-[11px] font-black">
              <Sparkles className="w-3 h-3" /> {tr('Mục II.4 · Ví dụ minh họa Adaptive Load')}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-bold">
              <Calendar className="w-3 h-3" /> {formatFullDateVi(sampleDate)} ({tr('Ngày trống của lớp 12/22 — không trùng lịch')})
            </span>
          </div>
          <h4 className="text-base font-black text-slate-900">
            {tr('Mô phỏng 1 ngày độc lập (Lớp 12/22) — Hệ thống tự tính sẵn K_class & phân luồng 4 Cổng CDC')}
          </h4>
          <p className="text-xs font-medium text-slate-600">
            {tr('Ngay khi giáo viên nhập bài, hệ thống tự động tính sẵn K_class và CDC thực tế (không chờ quá tải mới tính), giúp điều phối khách quan ngay cả khi bài trọng tâm được giao sau bài nhẹ hơn.')}
          </p>
        </div>

        <button
          type="button"
          onClick={pickRandomEmptyDate}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 px-3 py-2 text-xs font-extrabold text-slate-700 cursor-pointer shrink-0"
        >
          <Shuffle className="w-3.5 h-3.5 text-indigo-600" />
          {tr('Chọn ngẫu nhiên ngày trống khác')}
        </button>
      </div>

      {/* Step 1: AI Concise Pedagogical Explanation BEFORE Gate Proposals */}
      <div className="rounded-xl border border-indigo-200 bg-gradient-to-br from-indigo-50/90 via-blue-50/50 to-white p-4 space-y-2.5 text-xs text-slate-800">
        <div className="font-black text-indigo-950 flex items-center gap-2">
          <span className="w-7 h-7 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
            <Bot className="w-4 h-4" />
          </span>
          {tr('Bước 1 · Prompt AI giải thích cho giáo viên trước khi đề xuất phương án theo Cổng CDC')}
        </div>
        <p className="leading-relaxed">
          <strong>• Chỉ số CDC là gì?</strong> CDC (<em>Curriculum Disruption Cost</em> — Tổn thất Sư phạm) đo mức độ ảnh hưởng lên mạch kiến thức nếu bài tập bị cắt giảm hoặc đổi hình thức. Mọi môn học đều được tôn trọng bình đẳng; hệ thống đánh giá hoàn toàn khách quan dựa trên cấu trúc câu hỏi Bloom, năng lực thực tế của lớp (K<sub>class</sub>) và định hướng môn trọng tâm thi đại học:
        </p>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2 pt-0.5 text-[11px]">
          <div className="rounded-lg bg-white border border-blue-100 p-2.5">
            <strong className="text-rose-800">1. K<sub>class</sub> cao &amp; môn trọng tâm thi ĐH (Toán · 1.20)</strong>
            <p className="mt-0.5 text-slate-600 leading-relaxed">
              K<sub>class</sub> cao cho thấy lớp 12/22 cần tập trung cải thiện ở chuyên đề này, kết hợp Toán là môn trọng tâm thi đại học (khối A1) → rơi vào <strong>Cổng 4</strong>, được bảo vệ toàn vẹn câu cốt lõi.
            </p>
          </div>
          <div className="rounded-lg bg-white border border-blue-100 p-2.5">
            <strong className="text-emerald-800">2. K<sub>class</sub> thấp &amp; bản chất lớp chuyên (Anh · 0.63)</strong>
            <p className="mt-0.5 text-slate-600 leading-relaxed">
              12/22 là lớp chuyên Anh nên nền tảng đã rất vững → hệ thống mở dưới dạng <strong>Optional LU</strong> (Cổng 1) để học sinh chủ động tự luyện theo nhu cầu chứ không bắt buộc.
            </p>
          </div>
          <div className="rounded-lg bg-white border border-blue-100 p-2.5">
            <strong className="text-amber-900">3. Cấu trúc Bloom nặng thao tác cơ học (Văn · 0.94)</strong>
            <p className="mt-0.5 text-slate-600 leading-relaxed">
              Chép tay lý thuyết chiếm 35/45 phút ở mức NB–TH (<strong>Cổng 1</strong>) → đổi sang Mini-Quiz vẫn giữ trọn đọc văn bản &amp; câu Vận dụng, giảm áp lực ghi chép cho học sinh.
            </p>
          </div>
        </div>
        <p className="text-[11px] font-extrabold text-indigo-700 pt-1">
          ↓ {tr('Bước 2 · Sau khi giải thích căn cứ CDC & K_class, hệ thống đề xuất phương án xử lý theo từng Cổng để thầy/cô phê duyệt bên dưới:')}
        </p>
      </div>

      {/* Live Daily LU Bar + Quick Actions */}
      <div className={clsx(
        'rounded-xl border p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 transition-colors',
        isOverloaded ? 'border-rose-300 bg-rose-50/70' : 'border-emerald-300 bg-emerald-50/70'
      )}>
        <div className="space-y-1.5 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-black">
            <span className={isOverloaded ? 'text-rose-900' : 'text-emerald-900'}>
              {isOverloaded
                ? `🚨 ${tr('Tổng tải ngày')} ${format(parseISO(sampleDate), 'dd/MM')}: ${currentTotalLU.toFixed(2)} / ${MAX_LU_PER_DAY}.00 LU (${tr('Quá tải ≥ 5.0 LU')})`
                : `✓ ${tr('Tổng tải ngày')} ${format(parseISO(sampleDate), 'dd/MM')}: ${currentTotalLU.toFixed(2)} / ${MAX_LU_PER_DAY}.00 LU (${tr('An toàn — đã giảm')} ${savedLU.toFixed(2)} LU / ${savedMinutes} ${tr('phút')})`}
            </span>
          </div>
          <div className="w-full h-2.5 rounded-full bg-white/80 border border-slate-200 overflow-hidden">
            <div
              className={clsx(
                'h-full rounded-full transition-all duration-500',
                isOverloaded ? 'bg-rose-500' : 'bg-emerald-500'
              )}
              style={{ width: `${Math.min(100, (currentTotalLU / 6) * 100)}%` }}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={applyAll}
            disabled={allApproved}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 px-3.5 py-2 text-xs font-extrabold text-white shadow-xs cursor-pointer disabled:opacity-50"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            {tr('Áp dụng cả 3 đề xuất (5.1 → 3.3 LU)')}
          </button>
          <button
            type="button"
            onClick={resetAll}
            disabled={savedLU === 0}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-extrabold text-slate-700 cursor-pointer disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {tr('Đặt lại (5.1 LU)')}
          </button>
        </div>
      </div>

      {/* Interactive Table matching PDF II.4 */}
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="min-w-full text-left text-xs">
          <thead className="bg-slate-100 text-slate-700">
            <tr>
              <th className="border-b border-slate-200 px-3 py-2">{tr('Bài tập')}</th>
              <th className="border-b border-slate-200 px-3 py-2">{tr('Thông số tính toán')}</th>
              <th className="border-b border-slate-200 px-3 py-2">{tr('Tải LU & CDC ban đầu')}</th>
              <th className="border-b border-slate-200 px-3 py-2">{tr('Đề xuất can thiệp & Giải thích AI')}</th>
              <th className="border-b border-slate-200 px-3 py-2">{tr('Tải sau tối ưu / Hành động')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {II4_SCENARIO_TASKS.map(item => {
              const gate = getCDCGate(item.effectiveCDC, { isAtomic: item.isAtomic });
              const isApproved = approved[item.id];
              const deltaLU = item.initialLU - item.optimizedLU;
              return (
                <tr key={item.id} className={isApproved ? 'bg-emerald-50/40' : undefined}>
                  <td className="px-3 py-3 align-top max-w-[14rem]">
                    <div className="font-black text-slate-900">{item.subject}: {item.title}</div>
                    <p className="mt-1 text-[11px] text-slate-600 leading-relaxed">{item.details}</p>
                  </td>
                  <td className="px-3 py-3 align-top whitespace-nowrap tabular-nums text-[11px] font-semibold text-slate-700 space-y-0.5">
                    <div>K<sub>class</sub> = <strong>{item.kClass.toFixed(2)}</strong></div>
                    <div>K<sub>track</sub> = <strong>{item.kTrack.toFixed(2)}</strong></div>
                    <div>CDC<sub>lý thuyết</sub> = <strong>{item.theoreticalCDC.toFixed(2)}</strong></div>
                  </td>
                  <td className="px-3 py-3 align-top whitespace-nowrap space-y-1">
                    <div className="font-black text-slate-900 tabular-nums">{item.initialLU.toFixed(1)} LU</div>
                    <div className="text-[11px] font-bold text-slate-700 tabular-nums">CDC = {item.effectiveCDC.toFixed(2)}</div>
                    <span className={clsx('inline-block rounded-md border px-2 py-0.5 text-[10px] font-black', gate.badgeClass)}>
                      {tr('Cổng')} {gate.gate} ({gate.thresholdLabel})
                    </span>
                  </td>
                  <td className="px-3 py-3 align-top space-y-1.5 max-w-md">
                    <div className="font-extrabold text-slate-900">{item.proposalTitle}</div>
                    <p className="text-[11px] text-slate-700 leading-relaxed">{item.proposalDetail}</p>
                    <p className="rounded-lg bg-slate-50 border border-slate-200 p-2 text-[11px] text-slate-700 leading-relaxed">
                      <strong className="text-indigo-700">AI:</strong> {item.aiExplanation}
                    </p>
                  </td>
                  <td className="px-3 py-3 align-top space-y-2 whitespace-nowrap">
                    <div>
                      <div className="font-black text-emerald-800 tabular-nums">
                        {item.optimizedLU.toFixed(1)} LU
                      </div>
                      <div className="text-[11px] font-semibold text-slate-500">
                        ({tr('giảm')} {deltaLU.toFixed(1)} LU / {Math.round(deltaLU * 30)}p)
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleTask(item.id)}
                      className={clsx(
                        'inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-extrabold cursor-pointer transition-colors',
                        isApproved
                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                          : 'bg-blue-600 hover:bg-blue-700 text-white'
                      )}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {isApproved ? tr('Đã duyệt (Bấm hủy)') : tr('GV phê duyệt')}
                    </button>
                  </td>
                </tr>
              );
            })}
            <tr className="bg-slate-50 font-black text-slate-900">
              <td className="px-3 py-2.5">{tr('Tổng tải trong ngày')}</td>
              <td className="px-3 py-2.5 text-slate-400">—</td>
              <td className="px-3 py-2.5 text-rose-700 tabular-nums">5.1 LU ({tr('Quá tải ≥ 5 LU')})</td>
              <td className="px-3 py-2.5 font-semibold text-slate-700">
                {tr('Tối ưu chọn lọc theo Cổng CDC, giáo viên từng môn phê duyệt')}
              </td>
              <td className={clsx('px-3 py-2.5 tabular-nums', isOverloaded ? 'text-rose-700' : 'text-emerald-700')}>
                {currentTotalLU.toFixed(1)} LU {savedLU > 0 ? `(${tr('giảm')} ${savedLU.toFixed(1)} LU / ${savedMinutes}p)` : ''}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
};
