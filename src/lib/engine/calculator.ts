import { getSubjectKey } from './subject-group';

export const MINUTES_PER_LU = 30;
export const TEST15_THEORY_MINUTES = 15;
export const TEST15_DAILY_PRACTICE_MINUTES = 15;
export const MAX_LU_PER_DAY = 5;
export const MAX_LU_PER_WEEK = 25;
/** Cơ chế phân bổ 70/30 theo phân ban của Bộ GD&ĐT */
export const TRACK_DAILY_CAP_LU = 3.5;
export const TRACK_WEEKLY_CAP_LU = 17.5;
export const NON_TRACK_WEEKLY_CAP_LU = 7.5;

/**
 * Công thức LU_Bloom = T_theory (phút) / 30 (không làm tròn).
 */
export const calculateBloomLU = (theoryMinutes: number): number => theoryMinutes / MINUTES_PER_LU;

/**
 * Tính toán Load Unit từ số phút thực tế.
 * @param minutes Số phút thực tế
 * @returns Load Unit tương ứng (được làm tròn theo bước 0.5 để hiển thị nếu cần,
 *          nhưng hệ thống nội bộ sẽ lưu số phút chính xác)
 */
export const calculateLU = (minutes: number): number => {
  return Math.round((minutes / MINUTES_PER_LU) * 2) / 2;
};

/**
 * Tính toán số phút từ Load Unit.
 * @param lu Load Unit
 * @returns Số phút tương ứng
 */
export const calculateMinutes = (lu: number): number => {
  return lu * MINUTES_PER_LU;
};

export type QuestionLevel = 'l1' | 'l2' | 'l3' | 'l4';

/**
 * Bảng ma trận nhận thức Bloom theo độ khó ở Việt Nam:
 * 1. Nhận biết: 30–45 giây/câu (37.5s) -> 1.0 CDC
 * 2. Thông hiểu: 1 phút – 1 phút 30 giây/câu (75s) -> 1.0 CDC
 * 3. Vận dụng: 2 phút 30 giây – 3 phút/câu (165s) -> 3.5 CDC
 * 4. Vận dụng cao: 4 phút – 5 phút/câu (270s) -> 5.0 CDC
 */
export const BLOOM_SECONDS_PER_LEVEL: Readonly<Record<QuestionLevel, number>> = {
  l1: 37.5,
  l2: 75,
  l3: 165,
  l4: 270,
};

export const BLOOM_CDC_WEIGHTS: Readonly<Record<QuestionLevel, number>> = {
  l1: 1.0,
  l2: 1.0,
  l3: 3.5,
  l4: 5.0,
};

export const DEFAULT_SECONDS_PER_LEVEL: Record<QuestionLevel, number> = {
  l1: 37.5,
  l2: 75,
  l3: 165,
  l4: 270,
};

export const MATH_SECONDS_PER_LEVEL: Readonly<Record<QuestionLevel, number>> = {
  l1: 37.5,
  l2: 75,
  l3: 165,
  l4: 270,
};

export const getSecondsPerLevel = (subject?: string | null): Readonly<Record<QuestionLevel, number>> =>
  getSubjectKey(subject) === 'toan' ? MATH_SECONDS_PER_LEVEL : DEFAULT_SECONDS_PER_LEVEL;

export const LEVEL_LABELS: Record<QuestionLevel, string> = {
  l1: 'Nhận biết',
  l2: 'Thông hiểu',
  l3: 'Vận dụng',
  l4: 'Vận dụng cao',
};

export const QUESTION_LEVELS: QuestionLevel[] = ['l1', 'l2', 'l3', 'l4'];

export interface QuizDurationResult {
  /** Số câu theo từng mức độ */
  countByLevel: Record<QuestionLevel, number>;
  /** Số phút quy đổi của riêng từng mức độ (đã làm tròn lên) */
  minutesByLevel: Record<QuestionLevel, number>;
  totalQuestions: number;
  totalMinutes: number;
  totalLU: number;
}

/**
 * Tính thời gian làm quiz từ ma trận độ khó thay vì áp một định mức phẳng cho mọi câu.
 * @param questions Danh sách câu hỏi (chỉ cần trường level)
 * @param secondsPerLevel Định mức giây/câu, mặc định theo DEFAULT_SECONDS_PER_LEVEL
 */
export const calculateQuizDuration = (
  questions: { level?: string | null }[],
  secondsPerLevel: Readonly<Record<QuestionLevel, number>> = DEFAULT_SECONDS_PER_LEVEL
): QuizDurationResult => {
  const countByLevel: Record<QuestionLevel, number> = { l1: 0, l2: 0, l3: 0, l4: 0 };

  questions.forEach(q => {
    const level = (q.level || 'l1').trim().toLowerCase() as QuestionLevel;
    // Câu hỏi thiếu mức độ hoặc ghi sai được tính như mức nhận biết
    countByLevel[QUESTION_LEVELS.includes(level) ? level : 'l1'] += 1;
  });

  const minutesByLevel: Record<QuestionLevel, number> = { l1: 0, l2: 0, l3: 0, l4: 0 };
  let totalSeconds = 0;

  QUESTION_LEVELS.forEach(level => {
    const seconds = countByLevel[level] * (secondsPerLevel[level] ?? DEFAULT_SECONDS_PER_LEVEL[level]);
    totalSeconds += seconds;
    minutesByLevel[level] = Math.ceil(seconds / 60);
  });

  const totalMinutes = Math.ceil(totalSeconds / 60);

  return {
    countByLevel,
    minutesByLevel,
    totalQuestions: questions.length,
    totalMinutes,
    // Bài đã giao thì luôn chiếm ít nhất nửa LU, tránh hiển thị "0 LU" cho đề toàn câu dễ
    totalLU: totalMinutes > 0 ? Math.max(0.5, calculateLU(totalMinutes)) : 0,
  };
};

export const isAtomicTask = (type: string): boolean => {
  return type === 'quiz' || type === 'test15';
};

export const isDecomposableTask = (type: string): boolean => {
  return type !== 'quiz' && type !== 'test15';
};
