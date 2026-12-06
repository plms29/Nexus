import { BLOOM_CDC_WEIGHTS, BLOOM_SECONDS_PER_LEVEL, QUESTION_LEVELS, type QuestionLevel } from './calculator';
import { applyKFactors } from './k-factors';
import { isDecomposableType } from './task-templates';
import type { KFactors, Task, TaskType } from './types';

type QuizQuestion = { level?: string | null; minutes?: number; estimatedSeconds?: number };
export type BloomTimeBreakdown = Partial<Record<QuestionLevel, number>>;

const CDC_BY_TYPE: Record<Exclude<TaskType, 'quiz'>, number> = {
  short_exercise: 1.0,
  mindmap_short: 1.0,
  chart: 3.5,
  mindmap_long: 3.5,
  presentation_individual: 3.5,
  presentation_group: 3.5,
  essay: 5.0,
  project: 5.0,
  test15: 5.0,
};

/**
 * Công thức CDC_lý thuyết theo bảng ma trận Bloom:
 *   CDC_lý thuyết = Σ (p_j · w_j), với p_j = t_j / T_theory, Σ p_j = 1
 *   w_1 (Nhận biết) = 1.0, w_2 (Thông hiểu) = 1.0, w_3 (Vận dụng) = 3.5, w_4 (Vận dụng cao) = 5.0.
 */
export const theoreticalCDCFromBloom = (breakdown: BloomTimeBreakdown): number => {
  let totalTime = 0;
  let weighted = 0;
  for (const level of QUESTION_LEVELS) {
    const t = Number(breakdown[level] ?? 0);
    if (t > 0 && Number.isFinite(t)) {
      totalTime += t;
      weighted += t * BLOOM_CDC_WEIGHTS[level];
    }
  }
  return totalTime > 0 ? weighted / totalTime : 1.0;
};

export const theoreticalCDC = (
  type: TaskType,
  questions: readonly QuizQuestion[] = [],
  options?: { bloomBreakdown?: BloomTimeBreakdown; theoreticalCDCOverride?: number },
): number => {
  if (typeof options?.theoreticalCDCOverride === 'number' && Number.isFinite(options.theoreticalCDCOverride)) {
    return options.theoreticalCDCOverride;
  }
  if (options?.bloomBreakdown) {
    const sum = QUESTION_LEVELS.reduce((acc, l) => acc + Math.max(0, Number(options.bloomBreakdown?.[l] ?? 0)), 0);
    if (sum > 0) return theoreticalCDCFromBloom(options.bloomBreakdown);
  }
  if (type !== 'quiz') return Object.hasOwn(CDC_BY_TYPE, type) ? CDC_BY_TYPE[type] : 3.5;
  if (questions.length === 0) return 1.0;

  const timeByLevel: Record<QuestionLevel, number> = { l1: 0, l2: 0, l3: 0, l4: 0 };
  for (const q of questions) {
    const raw = q.level?.trim().toLowerCase() as QuestionLevel | undefined;
    const level: QuestionLevel = raw && QUESTION_LEVELS.includes(raw) ? raw : 'l1';
    const seconds =
      typeof q.estimatedSeconds === 'number' && q.estimatedSeconds > 0
        ? q.estimatedSeconds
        : typeof q.minutes === 'number' && q.minutes > 0
          ? q.minutes * 60
          : BLOOM_SECONDS_PER_LEVEL[level];
    timeByLevel[level] += seconds;
  }
  return theoreticalCDCFromBloom(timeByLevel);
};

export const effectiveCDC = applyKFactors;

export type CDCGateNumber = 1 | 2 | 3 | 4;

export interface CDCGateDefinition {
  gate: CDCGateNumber;
  thresholdLabel: string;
  severityLabel: string;
  name: string;
  mechanism: string;
  branches: string[];
  badgeClass: string;
  panelClass: string;
}

/** Hệ thống 4 Cổng Can thiệp Thích ứng theo chỉ số CDC thực tế (PDF mục II.3) */
export const CDC_GATES: Readonly<Record<CDCGateNumber, CDCGateDefinition>> = {
  1: {
    gate: 1,
    thresholdLabel: '≤ 1.5 CDC',
    severityLabel: 'Thấp',
    name: 'Chuyển đổi định dạng bài tập / Optional LU',
    mechanism: 'Áp dụng cho nhiệm vụ nặng thao tác cơ học (chép tay, soạn bài) hoặc câu hỏi chủ yếu mức Nhận biết – Thông hiểu.',
    branches: [
      'Đổi chép tay, soạn bài vào vở thành đọc hiểu + Mini-Quiz (10–15 câu) trên hệ thống.',
      'Chuyển bài luyện tập có CDC thấp hoặc K-class thấp sang Optional LU (tự luyện, không tính LU chính).',
    ],
    badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300',
    panelClass: 'border-emerald-200 bg-emerald-50/70 text-emerald-950',
  },
  2: {
    gate: 2,
    thresholdLabel: '1.5 < CDC ≤ 3.0',
    severityLabel: 'Trung bình',
    name: 'Phân rã & Cân bằng tải nhóm',
    mechanism: 'Áp dụng cho nhiệm vụ mở, cấu trúc tách rời (bài luận, sơ đồ tư duy nhiều bài, dự án nhỏ). Bài liền khối sẽ chuyển sang Cổng 3.',
    branches: [
      'Nhánh 2A (Đủ quỹ ngày / hạn linh hoạt): Phân rã theo cụm bước có ý nghĩa rồi rải lên các ngày tải thấp đúng trình tự.',
      'Nhánh 2B (Hạn cố định / thiếu ngày): Chuyển sang làm nhóm ngẫu nhiên (4–6–8 HS) + thuyết trình ngắn (3–4 slides), cộng cố định 30 phút (1 LU) họp & tập duyệt.',
    ],
    badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
    panelClass: 'border-amber-200 bg-amber-50/70 text-amber-950',
  },
  3: {
    gate: 3,
    thresholdLabel: '3.0 < CDC ≤ 4.5',
    severityLabel: 'Cao – Trọng tâm',
    name: 'Điều phối lịch nộp',
    mechanism: 'Áp dụng cho bài quan trọng, liền khối (Kiểm tra, Đúng/Sai) hoặc bài liền khối chuyển lên từ Cổng 2.',
    branches: [
      'Nhánh 3A (Hạn nộp có thể dời): Dời nguyên vẹn sang ngày trống trong cửa sổ 1–3 ngày học, đảm bảo ≤ 3.5 LU môn trọng tâm và ≤ 17.5 LU/tuần.',
      'Nhánh 3B (Hạn nộp cố định / hết ngày trống): Cắt giảm câu lặp cùng dạng giữ mục tiêu cốt lõi, hoặc giáo viên duyệt vượt ngưỡng kèm lý do lưu nhật ký.',
    ],
    badgeClass: 'bg-orange-100 text-orange-900 border-orange-300',
    panelClass: 'border-orange-200 bg-orange-50/70 text-orange-950',
  },
  4: {
    gate: 4,
    thresholdLabel: '> 4.5 CDC',
    severityLabel: 'Rất cao – Trọng tâm cao',
    name: 'Bảo vệ vùng nhận thức trọng tâm',
    mechanism: 'Khóa lịch bảo vệ môn trọng tâm, tự động đặt lịch ôn trước 2 ngày cho bài kiểm tra 15 phút và điều phối các bài CDC thấp hơn.',
    branches: [
      'Với bài kiểm tra 15 phút: Đặt lịch ôn trước 2 ngày trên Workmap, mỗi ngày sinh 1 đề ôn thử theo đúng cấu trúc giáo viên nhập (~30 phút / 1 LU).',
      'Khi phát sinh xung đột > 5.0 LU: Đẩy bài CDC thấp hơn sang Cổng 1–3; nếu ≥ 2 bài Cổng 4 trùng ngày, báo đồng thời GV liên quan & GVCN (lưu nhật ký nếu buộc giữ cả hai).',
    ],
    badgeClass: 'bg-rose-100 text-rose-900 border-rose-300',
    panelClass: 'border-rose-200 bg-rose-50/70 text-rose-950',
  },
};

export interface ResolvedCDCGate extends CDCGateDefinition {
  rawGate: CDCGateNumber;
  escalatedFromGate2: boolean;
}

/** Phân luồng chỉ số CDC thực tế vào đúng 1 trong 4 cổng can thiệp. */
export const getCDCGate = (
  effectiveCdcValue: number,
  options?: { isAtomic?: boolean },
): ResolvedCDCGate => {
  let rawGate: CDCGateNumber;
  if (effectiveCdcValue <= 1.5 + 1e-9) rawGate = 1;
  else if (effectiveCdcValue <= 3.0 + 1e-9) rawGate = 2;
  else if (effectiveCdcValue <= 4.5 + 1e-9) rawGate = 3;
  else rawGate = 4;

  const escalatedFromGate2 = rawGate === 2 && Boolean(options?.isAtomic);
  const effectiveGate: CDCGateNumber = escalatedFromGate2 ? 3 : rawGate;
  return {
    ...CDC_GATES[effectiveGate],
    rawGate,
    escalatedFromGate2,
  };
};

export type CDCInterventionAction = 'optional' | 'group' | 'deadline' | 'scope';
export type CDCInterventionTask = Pick<Task, 'id' | 'type'> & KFactors & {
  isGroup?: boolean;
  questions?: readonly QuizQuestion[];
  demo?: Task['demo'];
};

/** Pass all eligible assignments in a class's week, including the pending assignment, with quiz questions loaded. */
export const rankInterventions = <T extends CDCInterventionTask>(tasks: readonly T[]) =>
  tasks.map(task => {
    const difficulty = theoreticalCDC(task.type, task.questions, {
      bloomBreakdown: task.demo?.bloomBreakdown,
      theoreticalCDCOverride: task.demo?.theoreticalCDC,
    });
    const effective = effectiveCDC(difficulty, task);
    const decomposable = isDecomposableType(task.type);
    const gate = getCDCGate(effective, { isAtomic: !decomposable });

    let actions: CDCInterventionAction[];
    if (gate.gate === 1 || task.demo?.optionalStudy) {
      actions = ['optional', 'deadline'];
    } else if (gate.gate === 2) {
      actions = ['group', 'deadline', 'scope'];
    } else if (gate.gate === 3) {
      actions = ['deadline', 'scope'];
    } else {
      // Cổng 4: bảo vệ vùng nhận thức trọng tâm — hạn chế tối đa cắt xén, chỉ dời lịch nếu bắt buộc
      actions = ['deadline'];
    }

    if (actions[0] === 'group' && (task.isGroup || task.type === 'presentation_group' || !decomposable)) {
      actions.shift();
    }
    return { task, theoreticalCDC: difficulty, effectiveCDC: effective, gate, actions };
  }).sort((a, b) => a.effectiveCDC - b.effectiveCDC);
