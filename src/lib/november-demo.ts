import { addDays, format, parseISO } from 'date-fns';
import { normalizeClassId } from './class-utils';
import { getSubjectKey } from './engine/subject-group';

export const NOVEMBER_DEMO_CLASS = '12/22';
export const NOVEMBER_DEMO_SUBJECTS = ['Toán', 'Vật lý', 'Tiếng Anh'];
export const NOVEMBER_DEMO_BUCKET = 'nexus-assignments';
export const NOVEMBER_DEMO_START = '2026-11-10';
export const NOVEMBER_DEMO_END = '2026-12-05';
export const NOVEMBER_DEMO_MILESTONE_COUNT = 16;

// Shorter assignments proposed in the November scenario, keyed by the seeded task IDs.
export const NOVEMBER_DEMO_REDUCTIONS: Record<string, { minutes: number; title: string }> = {
  '12221126-bf8e-85ca-a0b2-d5abd3393eb6': { minutes: 15, title: 'Ôn bằng Mini-Test trọng tâm 15 phút (trước 2 ngày)' },
  '12221126-ac9f-8a25-a03f-fea8a35ed642': { minutes: 20, title: 'Đọc tài liệu + Làm Mini-Quiz 10 câu trắc nghiệm' },
  '12221126-21bb-836a-ad06-385b1ccc1f48': { minutes: 15, title: 'Tổng hợp lý thuyết + Mini-Test (10 TN + 2 TL)' },
};

export const NOVEMBER_DEMO_WEEKS = Array.from({ length: 4 }, (_, index) => {
  const monday = addDays(parseISO('2026-11-09'), index * 7);
  return { week: index + 1, start: format(monday, 'yyyy-MM-dd'), end: format(addDays(monday, 6), 'yyyy-MM-dd') };
});

export function isClassSubject(classId: string, subject: string) {
  return normalizeClassId(classId) !== NOVEMBER_DEMO_CLASS || !['hoa hoc', 'sinh hoc'].includes(getSubjectKey(subject));
}
