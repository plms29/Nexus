import { getClassRoster } from './class-roster';
import { normalizeClassId } from './class-utils';
import { getSubjectKey } from './engine/subject-group';
import type { Task } from './engine/types';

export interface TeacherAccountProfile {
  id: string;
  email: string;
  name: string;
  role: 'teacher' | 'admin';
  subjects: string[];
  classes: string[];
  /** Admin hoặc tài khoản điều phối toàn trường (phụ trách đa môn) có toàn quyền xem/điều phối. */
  isFullAccess: boolean;
}

const normalizeName = (value?: string | null) =>
  (value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().trim();

export function canTeacherManageSubject(profile: TeacherAccountProfile | null, subject: string): boolean {
  if (!profile || profile.isFullAccess || profile.subjects.length === 0) return true;
  const target = getSubjectKey(subject);
  if (!target) return true;
  return profile.subjects.some(s => getSubjectKey(s) === target);
}

export function canTeacherManageClass(profile: TeacherAccountProfile | null, classId: string): boolean {
  if (!profile || profile.isFullAccess || profile.classes.length === 0) return true;
  const target = normalizeClassId(classId);
  if (!target) return true;
  return profile.classes.some(c => normalizeClassId(c) === target);
}

export function canTeacherEditTask(profile: TeacherAccountProfile | null, task: Pick<Task, 'class_id' | 'subject_id' | 'teacher_name'>): boolean {
  if (!profile || profile.isFullAccess) return true;
  if (!canTeacherManageClass(profile, task.class_id)) return false;
  if (canTeacherManageSubject(profile, task.subject_id)) return true;
  if (task.teacher_name && profile.name && normalizeName(task.teacher_name) === normalizeName(profile.name)) {
    return true;
  }
  return false;
}

export function canTeacherEditClassTrack(profile: TeacherAccountProfile | null, classId: string): boolean {
  if (!profile || profile.isFullAccess || profile.role === 'admin') return true;
  const homeroom = getClassRoster(classId)?.homeroomTeacher;
  if (homeroom && profile.name && normalizeName(homeroom) === normalizeName(profile.name)) {
    return true;
  }
  return false;
}
