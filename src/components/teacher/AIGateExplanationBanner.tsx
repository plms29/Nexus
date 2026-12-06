'use client';

import React from 'react';
import { ArrowDown, Bot } from 'lucide-react';
import clsx from 'clsx';
import { useTranslate } from '@/lib/i18n';
import { getSubjectKey } from '@/lib/engine/subject-group';
import type { ResolvedCDCGate } from '@/lib/engine/cdc';

interface AIGateExplanationBannerProps {
  classId: string;
  subjectId: string;
  taskTitle?: string;
  kClass: number;
  kTrack: number;
  effectiveCDC: number;
  gate: ResolvedCDCGate;
  customHeadline?: string | null;
}

/**
 * Bước 1 trước khi hiển thị các phương án xử lý theo Cổng CDC:
 * AI giải thích ngắn gọn CDC là gì và vì sao dựa trên K_class, đặc thù lớp học
 * và chỉ số CDC để gợi ý phương án tối ưu mà vẫn tôn trọng giá trị sư phạm mọi môn.
 */
export const AIGateExplanationBanner: React.FC<AIGateExplanationBannerProps> = ({
  classId,
  subjectId,
  taskTitle,
  kClass,
  kTrack,
  effectiveCDC,
  gate,
  customHeadline,
}) => {
  const tr = useTranslate();
  const subjectKey = getSubjectKey(subjectId);
  const isClass1222 = classId.replace(/\s+/g, '') === '12/22';

  const buildReason = (): string => {
    if (kClass <= 0.8) {
      const specialty =
        isClass1222 && subjectKey === 'tieng anh'
          ? ' (đúng bản chất lớp 12/22 là lớp chuyên Anh)'
          : '';
      return `Chỉ số K_class = ${kClass.toFixed(2)} cho thấy nền tảng môn ${subjectId} của lớp ${classId} đã rất vững${specialty}. Với CDC thực tế = ${effectiveCDC.toFixed(2)} (Cổng ${gate.gate}), hệ thống đề xuất chuyển sang Optional LU để học sinh chủ động tự luyện theo nhu cầu chứ không bắt buộc, tạo thêm không gian cho những nội dung lớp đang cần bồi dưỡng thêm.`;
    }

    if (kTrack >= 1.15 && kClass >= 1.05) {
      return `Môn ${subjectId} thuộc nhóm môn trọng tâm thi đại học của lớp ${classId} (K_track = ${kTrack.toFixed(2)}), đồng thời chỉ số K_class = ${kClass.toFixed(2)} cho thấy lớp còn đang cần tập trung cải thiện và dành thêm thời gian củng cố. Với CDC thực tế = ${effectiveCDC.toFixed(2)} (Cổng ${gate.gate}), hệ thống ưu tiên bảo vệ trọn vẹn phần kiến thức cốt lõi của thầy/cô.`;
    }

    if (gate.gate === 1) {
      return `Bài tập có CDC thực tế = ${effectiveCDC.toFixed(2)} (Cổng 1 — ${gate.thresholdLabel}) do phần lớn thời lượng tập trung vào thao tác cơ học hoặc câu hỏi mức Nhận biết – Thông hiểu. Đổi định dạng phần ghi nhớ sang Mini-Quiz hoặc Optional LU giúp giữ nguyên trọn vẹn mục tiêu cốt lõi của thầy/cô mà giảm đáng kể áp lực thời gian cho học sinh.`;
    }

    if (gate.gate === 2) {
      return `Với CDC thực tế = ${effectiveCDC.toFixed(2)} (Cổng 2 — ${gate.thresholdLabel}) và K_class = ${kClass.toFixed(2)}, bài tập có cấu trúc mở nên hoàn toàn có thể phân rã theo bước hoặc cân bằng tải nhóm (4–6–8 HS) để giữ nguyên chiều sâu kiến thức của môn ${subjectId} mà không làm ngày học bị dồn tải.`;
    }

    if (gate.gate === 3) {
      return `Với CDC thực tế = ${effectiveCDC.toFixed(2)} (Cổng 3 — ${gate.thresholdLabel}), đây là nhiệm vụ liền khối quan trọng của môn ${subjectId}. Hệ thống không cắt xén kiến thức cốt lõi mà ưu tiên điều phối lịch nộp sang ngày tải thấp (hoặc tinh gọn câu lặp dạng nếu hạn cố định).`;
    }

    return `Với CDC thực tế = ${effectiveCDC.toFixed(2)} (Cổng 4 — ${gate.thresholdLabel}) và K_class = ${kClass.toFixed(2)}, bài tập thuộc vùng nhận thức trọng tâm của lớp ${classId}. Hệ thống ưu tiên giữ nguyên nội dung cốt lõi và phối hợp giảm tải nhẹ nhàng ở các nhiệm vụ có CDC thấp hơn trùng ngày.`;
  };

  return (
    <div className="rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50/90 via-blue-50/50 to-white p-4 space-y-2.5 text-xs text-slate-800 shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-black text-indigo-950">
          <span className="w-7 h-7 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
            <Bot className="w-4 h-4" />
          </span>
          <span>
            {tr('Bước 1 · AI giải thích cho giáo viên trước khi đề xuất phương án')}
            {taskTitle ? ` (${tr(subjectId)} · ${tr(taskTitle)})` : ''}
          </span>
        </div>
        <span className={clsx('rounded-lg border px-2 py-0.5 text-[11px] font-black', gate.badgeClass)}>
          {tr('Cổng')} {gate.gate} · {gate.thresholdLabel}
        </span>
      </div>

      <p className="leading-relaxed text-slate-700">
        <strong>• {tr('CDC là gì?')}</strong>{' '}
        {tr('CDC (Chỉ số Tổn thất Sư phạm) đo mức độ ảnh hưởng đến tiến trình học nếu bài tập bị điều chỉnh — mọi môn học đều được tôn trọng bình đẳng, hệ thống chỉ căn cứ khách quan vào độ khó Bloom, năng lực thực tế của lớp (K_class) và định hướng môn trọng tâm thi đại học (K_track).')}
      </p>

      <p className="rounded-xl bg-white/90 border border-indigo-100 p-3 leading-relaxed font-semibold text-slate-800">
        <strong>• {tr('Vì sao hệ thống đề xuất phương án này?')}</strong>{' '}
        {customHeadline || buildReason()}
      </p>

      <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-indigo-700 pt-0.5">
        <ArrowDown className="w-3.5 h-3.5 shrink-0" />
        <span>
          {tr('Bước 2 · Đề xuất phương án xử lý theo')} {tr('Cổng')} {gate.gate} ({tr(gate.name)}) {tr('để thầy/cô xem xét và phê duyệt bên dưới:')}
        </span>
      </div>
    </div>
  );
};
