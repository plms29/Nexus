import { format, addDays, parseISO, isBefore } from 'date-fns';
import { now as demoNow } from '../demo-clock';
import { fill, type Lang } from '../i18n/translate';
import type { TaskType } from './types';
import { test15StudyDates } from './workload';

/** Sau giờ này thì ngày hôm đó coi như đã hết quỹ thời gian tự học của học sinh */
export const LATE_ASSIGNMENT_HOUR = 19;

export interface LateAssignmentCheck {
  /** Giáo viên đang giao bài sau 19:00 */
  isLate: boolean;
  /** Ngày sớm nhất còn xếp được việc cho học sinh */
  earliestWorkDate: string;
  /** Hạn nộp hiện tại rơi vào vùng quá gấp so với ngày bắt đầu hợp lệ */
  isDeadlineTooTight: boolean;
  /** Hạn nộp tối thiểu nên đặt để học sinh có ít nhất một ngày trọn vẹn */
  suggestedDeadline: string;
  reason: string;
}

/**
 * Áp luật "giao bài quá muộn" của tài liệu: nếu giáo viên bấm giao sau 19:00 thì
 * ngày hôm đó không còn là ngày làm bài hợp lệ, mọi việc phải đẩy sang ngày kế tiếp.
 * Muốn giữ hạn gấp hơn thì giáo viên phải nhập lý do (ghi vào audit log).
 *
 * @param startDate Ngày giao dự kiến (yyyy-MM-dd)
 * @param deadline Hạn nộp (hoặc ngày kiểm tra đối với test15) dự kiến (yyyy-MM-dd)
 * @param now Thời điểm hiện tại, truyền vào để kiểm thử được
 * @param lang Ngôn ngữ thông báo
 * @param taskType Dạng bài; với test15 thì kiểm tra theo ngày ôn tập (trước ngày kiểm tra 1 ngày)
 */
export const checkLateAssignment = (
  startDate: string,
  deadline: string,
  now: Date = demoNow(),
  lang: Lang = 'vi',
  taskType?: TaskType
): LateAssignmentCheck => {
  const today = format(now, 'yyyy-MM-dd');
  const isLate = now.getHours() >= LATE_ASSIGNMENT_HOUR;

  // Chỉ đẩy lịch khi bài được giao cho chính hôm nay; giao trước cho ngày mai thì không ảnh hưởng
  const startsToday = startDate <= today;
  const earliestWorkDate = isLate && startsToday
    ? format(addDays(parseISO(today), 1), 'yyyy-MM-dd')
    : (startDate > today ? startDate : today);

  const isTest15 = taskType === 'test15';
  const [studyDay1, studyDay2] = isTest15 ? test15StudyDates(deadline) : [deadline, deadline];
  const effectiveWorkDeadline = isTest15 ? studyDay2 : deadline;
  const suggestedDeadline = isTest15
    ? format(addDays(parseISO(earliestWorkDate), 2), 'yyyy-MM-dd')
    : earliestWorkDate;
  const isDeadlineTooTight = isBefore(parseISO(effectiveWorkDeadline), parseISO(earliestWorkDate));
  const hasPartialRevisionWindow = isTest15 && !isDeadlineTooTight && isBefore(parseISO(studyDay1), parseISO(earliestWorkDate));

  let reason = '';
  if (isLate && startsToday) {
    if (isDeadlineTooTight && isTest15) {
      reason = fill(
        'Bài kiểm tra 15 phút được giao sau {hour}:00 nên hôm nay ({today}) không còn là ngày ôn tập hợp lệ, trong khi lịch ôn tự động trước 2 ngày rơi vào {studyDay1}–{studyDay2} (trước ngày kiểm tra {deadline}).',
        { hour: LATE_ASSIGNMENT_HOUR, today, studyDay1, studyDay2, deadline },
        lang
      );
    } else if (isDeadlineTooTight) {
      reason = fill(
        'Bài được giao sau {hour}:00 nên hôm nay ({today}) không còn là ngày làm bài hợp lệ, mà hạn nộp lại là {deadline}. Học sinh không còn ngày nào để làm bài.',
        { hour: LATE_ASSIGNMENT_HOUR, today, deadline },
        lang
      );
    } else {
      reason = fill(
        'Bài được giao sau {hour}:00 nên hôm nay ({today}) đã hết quỹ thời gian tự học. Lịch làm bài bắt đầu từ {start}.',
        { hour: LATE_ASSIGNMENT_HOUR, today, start: earliestWorkDate },
        lang
      );
    }
  } else if (isDeadlineTooTight) {
    reason = isTest15
      ? fill(
          'Lịch ôn tự động trước 2 ngày của bài kiểm tra 15 phút ({studyDay1}–{studyDay2}, trước ngày kiểm tra {deadline}) sớm hơn ngày bắt đầu làm bài {start}.',
          { studyDay1, studyDay2, deadline, start: earliestWorkDate },
          lang
        )
      : fill(
          'Hạn nộp {deadline} sớm hơn ngày bắt đầu làm bài {start}.',
          { deadline, start: earliestWorkDate },
          lang
        );
  } else if (hasPartialRevisionWindow) {
    reason = fill(
      'Hệ thống mặc định tự sinh đề ôn trước 2 ngày ({studyDay1} và {studyDay2}), nhưng từ {start} tới ngày kiểm tra {deadline} chỉ còn 1 ngày ôn trọn vẹn.',
      { studyDay1, studyDay2, start: earliestWorkDate, deadline },
      lang
    );
  }

  return { isLate: isLate && startsToday, earliestWorkDate, isDeadlineTooTight, suggestedDeadline, reason };
};
