export type TaskType = 'quiz' | 'test15' | 'chart' | 'mindmap_short' | 'short_exercise' | 'essay' | 'mindmap_long' | 'presentation_individual' | 'presentation_group' | 'project';

export interface Task {
  id: string;
  title: string;
  type: TaskType;
  class_id: string;
  subject_id: string;
  deadline: string; // ISO Date
  isGroup: boolean;
  is_optional?: boolean;
  questions?: { level?: string | null; minutes?: number; estimatedSeconds?: number }[];
  topic?: string;
  learning_objectives?: string;
  outline?: { id: string; text: string }[];
  essay_steps?: { id: string; stepName: string; minutes: number; note: string }[];
  is_outline_approved?: boolean;
  /** Giáo viên bộ môn đã giao bài, để cả lớp thấy bài nào của ai */
  teacher_name?: string | null;
  /** Dữ liệu của kịch bản Workmap lớp 12/22. */
  demo?: {
    milestone?: number;
    phase?: 1 | 2;
    assignedOn: string;
    teacherMinutes: number;
    theoreticalCDC?: number;
    bloomBreakdown?: Partial<Record<'l1' | 'l2' | 'l3' | 'l4', number>>;
    reportKey?: string;
    attachment?: string;
    optionalStudy?: boolean;
    lockWorkmapDate?: string;
    protectWindow?: string;
    conflict?: string;
    solution?: string;
    aiSummary?: string;
    aiSampleQuestions?: { q: string; options?: string[]; answer?: string }[];
  };
  /** Danh sách nhóm khi bài được giao theo hình thức làm nhóm */
  student_groups?: StudentGroupPlan | null;
}

export interface StudentGroup {
  name: string;
  members: string[];
}

export interface StudentGroupPlan {
  /** Số thành viên tối đa mỗi nhóm giáo viên đã chọn */
  size: number;
  groups: StudentGroup[];
}

export interface TaskStep {
  step_name: string;
  estimated_minutes: number;
  estimated_LU: number;
  dependency?: string; // name of the previous step
  earliest_start_date: string; // ISO Date
  latest_finish_date: string; // ISO Date
  is_splittable: boolean;
}

export interface TaskAnalysis {
  task_type: TaskType;
  topic: string;
  learning_objectives: string;
  estimated_total_minutes: number;
  total_LU: number;
  task_breakdown: TaskStep[];
  suggested_daily_schedule: Record<string, number>; // Date -> LU
  overloaded_dates: string[];
  reason_for_overload: string;
  intervention_options: string[];
  learning_objectives_preserved: boolean;
  new_LU_after_adjustment?: number;
}

export type SubjectGroup = 'natural' | 'social';
export type ClassTrack = 'toan-ly-anh' | 'toan-ly-hoa' | 'unweighted';

export interface KFactors {
  kTrack?: number;
  kClass?: number;
}

export interface WorkmapEntry {
  date: string; // ISO Date
  subject_group: SubjectGroup;
  /** Unadjusted theoretical minutes. Evaluate effective load separately. */
  minutes: number;
  lu: number;
  task_id: string;
  step_name?: string;
}

export interface AuditLog {
  id?: string;
  timestamp: string;
  task_id: string;
  task_title?: string;
  teacher_id?: string;
  teacher_name?: string;
  class_id?: string;
  subject_id?: string;
  reason: string;
  severity: 'critical' | 'soft';
  /** Số phút vượt ngưỡng 5 LU/ngày tại thời điểm ghi đè */
  excess_minutes?: number;
  deadline?: string;
}
