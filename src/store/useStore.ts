'use client';
import { create } from 'zustand';
import type { WorkmapEntry, Task } from '../lib/engine/types';
import { buildWorkload, reviewSchedules, type Schedule, type TimeReport } from '../lib/engine/workload';
import type { ClassTrack } from '../lib/engine/types';
import type { QuestionItem } from '../lib/api';
import { fill } from '../lib/i18n/translate';
import { useLanguage } from '../lib/i18n';
import { MAX_LU_PER_DAY, MINUTES_PER_LU } from '../lib/engine/calculator';
import { format } from 'date-fns';
import { now } from '../lib/demo-clock';
import { fetchTasks, fetchWorkmap, fetchCalibration, persistSchedules, persistTaskReschedule, updateTaskInDb, deleteTaskFromDb } from '../lib/api';
import { DEFAULT_CLASS_ID, normalizeClassId, normalizeClassList, resolveStudentClassId } from '../lib/class-utils';
import { isClassSubject } from '../lib/november-demo';
import { checkLateAssignment } from '../lib/engine/late-assignment';

let loadVersion = 0;
let calibrationVersion = 0;

interface User {
  username: string;
  role: 'teacher' | 'student' | 'admin';
  name: string;
}

export interface StudentProfile {
  name: string;
  classId: string;
  school: string;
  province: string;
  avatar: string;
  isOnboarded: boolean;
}

export interface QuizResult {
  taskId: string;
  score: number | null;
  totalQuestions: number;
  percentage: number | null;
  completedAt: string;
  gradingMode?: 'graded' | 'mixed' | 'self_review';
  shortAnswerCount?: number;
}

interface AppState {
  workmap: WorkmapEntry[];
  tasks: Task[];
  auditLogs: import('../lib/engine/types').AuditLog[];
  selectedDate: string | null;
  reports: TimeReport[];
  settings: Record<string, ClassTrack>;
  schemaWarning: boolean;
  refreshCalibration: (classId?: string) => Promise<void>;
  user: User | null;
  activeTab: 'workmap' | 'assignments' | 'audit_logs';
  classes: any[];
  subjects: any[];
  studentProfile: StudentProfile;
  quizResults: Record<string, QuizResult>;

  loadStudentData: () => Promise<void>;
  setStudentProfile: (profile: Partial<StudentProfile>) => void;
  addQuizResult: (result: QuizResult) => void;
  addTask: (task: Task) => void;
  updateTask: (taskId: string, updates: Partial<Task>) => Promise<boolean>;
  deleteTask: (taskId: string) => Promise<boolean>;
  addWorkmapEntry: (entry: WorkmapEntry) => void;
  addAuditLog: (log: import('../lib/engine/types').AuditLog) => void;
  setSelectedDate: (date: string | null) => void;
  login: (user: User) => void;
  logout: () => void;
  setActiveTab: (tab: 'workmap' | 'assignments' | 'audit_logs') => void;
  loadData: (classId?: string) => Promise<void>;
  autoScheduleTask: (plans: Schedule[], startDate: string, questions: QuestionItem[], reason?: string) => Promise<boolean>;
  rescheduleTask: (plans: Schedule[], startDate: string, reason?: string) => ReturnType<typeof persistTaskReschedule>;
}

export const useStore = create<AppState>((set, get) => ({
  workmap: [],
  tasks: [],
  auditLogs: [],
  selectedDate: format(now(), 'yyyy-MM-dd'),
  reports: [],
  settings: {},
  schemaWarning: false,
  refreshCalibration: async classId => {
    const version = ++calibrationVersion;
    const data = await fetchCalibration(classId);
    if (version === calibrationVersion) set(data);
  },
  user: null,
  activeTab: 'workmap',
  classes: [],
  subjects: [],
  studentProfile: {
    name: '',
    classId: '',
    school: '',
    province: '',
    avatar: 'https://api.dicebear.com/7.x/adventurer/svg?seed=Felix&backgroundColor=b6e3f4',
    isOnboarded: false
  },
  quizResults: {},

  setStudentProfile: (profile) => {
    const normalizedProfile = profile.classId
      ? { ...profile, classId: normalizeClassId(profile.classId) }
      : profile;
    const newProfile = { ...get().studentProfile, ...normalizedProfile };
    set({ studentProfile: newProfile });
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('nexus_student_profile', JSON.stringify(newProfile));
      } catch (e) {}
    }
    if (profile.classId) {
      get().loadStudentData();
    }
  },

  addQuizResult: (result) => set(state => ({
    quizResults: { ...state.quizResults, [result.taskId]: result }
  })),

  addTask: (task: Task) => set((state: AppState) => ({ tasks: [...state.tasks, task] })),
  
  updateTask: async (taskId: string, updates: Partial<Task>) => {
    const res = await updateTaskInDb(taskId, updates);
    if (res.success) {
      set(state => ({
        tasks: state.tasks.map(t => t.id === taskId ? { ...t, ...updates } : t)
      }));
      return true;
    }
    return false;
  },

  deleteTask: async (taskId: string) => {
    const res = await deleteTaskFromDb(taskId);
    if (res.success) {
      set(state => ({
        tasks: state.tasks.filter(t => t.id !== taskId),
        workmap: state.workmap.filter(w => w.task_id !== taskId)
      }));
      return true;
    }
    return false;
  },

  addWorkmapEntry: (entry: WorkmapEntry) => set((state: AppState) => ({ workmap: [...state.workmap, entry] })),
  
  addAuditLog: (log) => set((state: AppState) => ({ auditLogs: [log, ...state.auditLogs] })),
  
  setSelectedDate: (date: string | null) => set({ selectedDate: date }),
  
  login: (user) => {
    set({ user, activeTab: 'workmap' });
  },
  
  logout: () => {
    set({ user: null, activeTab: 'workmap' });
  },
  
  setActiveTab: (tab) => set({ activeTab: tab }),
  
  
  loadData: async (classId?: string) => {
    const version = ++loadVersion;
    const { supabase } = await import('../lib/supabase');
    const { fetchTeacherProfile } = await import('../lib/api');
    const { data: { user } } = await supabase.auth.getUser();
    
    let loadedClasses = [DEFAULT_CLASS_ID, '10A2', '11B1', '12A5'];
    let loadedSubjects = ['Ngữ văn', 'Toán', 'Vật lý', 'Hóa học', 'Tin học', 'Tiếng Anh'];

    if (user) {
      try {
        const profile = await fetchTeacherProfile(user.id);
        if (profile) {
          if (profile.classes && profile.classes.length > 0) {
            loadedClasses = normalizeClassList(profile.classes);
          }
          if (profile.subjects && profile.subjects.length > 0) loadedSubjects = profile.subjects;
        }
      } catch (e) {
        console.warn('Teacher profile check skipped:', e);
      }
    }

    if (version !== loadVersion) return;
    set({ classes: loadedClasses, subjects: loadedSubjects });

    const [tasks, workmap] = await Promise.all([fetchTasks(classId), fetchWorkmap(classId), get().refreshCalibration(classId)]);
    if (version === loadVersion) {
      const visibleTasks = tasks.filter(task => isClassSubject(task.class_id, task.subject_id));
      const visibleIds = new Set(visibleTasks.map(task => task.id));
      set({ tasks: visibleTasks, workmap: workmap.filter(entry => visibleIds.has(entry.task_id)) });
    }
  },

  loadStudentData: async () => {
    const version = ++loadVersion;
    const { supabase } = await import('../lib/supabase');
    const { fetchStudentProfile, fetchTasks, fetchWorkmap } = await import('../lib/api');
    
    let savedLocalProfile: StudentProfile | null = null;
    try {
      if (typeof window !== 'undefined') {
        const raw = localStorage.getItem('nexus_student_profile');
        if (raw) savedLocalProfile = JSON.parse(raw);
      }
    } catch (e) {}

    const { data: { user } } = await supabase.auth.getUser();

    let activeProfile: StudentProfile = savedLocalProfile || get().studentProfile;

    if (user) {
      const profile = await fetchStudentProfile(user.id);
      if (profile && profile.isOnboarded) {
        activeProfile = { ...activeProfile, ...profile };
      } else {
        const metaClassId = normalizeClassId(user.user_metadata?.class_id);
        activeProfile = {
          ...activeProfile,
          name: user.user_metadata?.name || user.user_metadata?.full_name || activeProfile.name,
          avatar: user.user_metadata?.avatar || activeProfile.avatar,
          classId: activeProfile.classId || metaClassId,
          school: activeProfile.school || user.user_metadata?.school || '',
          province: activeProfile.province || user.user_metadata?.province || '',
          isOnboarded: false,
        };
      }
    }

    if (version !== loadVersion) return;
    if (activeProfile && (activeProfile.isOnboarded || activeProfile.name)) {
      set({ studentProfile: activeProfile });
    }

    const targetClass = resolveStudentClassId(activeProfile.classId)
      || normalizeClassId(user?.user_metadata?.class_id);
    if (!targetClass) {
      ++calibrationVersion;
      set({ tasks: [], workmap: [], reports: [], settings: {}, schemaWarning: false });
      return;
    }

    const [tasks, workmap] = await Promise.all([fetchTasks(targetClass), fetchWorkmap(targetClass), get().refreshCalibration(targetClass)]);
    if (version === loadVersion) {
      const visibleTasks = tasks.filter(task => isClassSubject(task.class_id, task.subject_id));
      const visibleIds = new Set(visibleTasks.map(task => task.id));
      set({ tasks: visibleTasks, workmap: workmap.filter(entry => visibleIds.has(entry.task_id)) });
    }
  },

  autoScheduleTask: async (plans, startDate, questions, reason) => {
    const { reports, settings, tasks, workmap } = get();
    const pending = plans[0].task;
    const workload = buildWorkload(reports, settings, tasks, workmap);
    const review = reviewSchedules(tasks, workmap, workload, plans);
    const late = checkLateAssignment(startDate, pending.deadline, now(), useLanguage.getState().lang, pending.type).isDeadlineTooTight;
    if ((review.requiresOverride || late) && !reason?.trim()) return false;
    const excess = Math.max(0, ...review.overloadedDates.map(d => review.minutesByDate[d] - MAX_LU_PER_DAY * MINUTES_PER_LU));
    const weekly = review.overloadedWeeks.length > 0;
    const weekNotes = review.overloadedWeeks.map(week => fill('Tuần {week} vượt giới hạn ({lu}/25 LU thực tế).',
      { week, lu: (review.minutesByWeek[week] / MINUTES_PER_LU).toFixed(2) }, useLanguage.getState().lang));
    const audit = reason?.trim() ? {
      reason: [reason.trim(), ...weekNotes].join(' '),
      severity: (weekly || late || excess > 30 ? 'critical' : 'soft') as 'critical' | 'soft',
      excess_minutes: Math.ceil(excess),
    } : undefined;
    if (!await persistSchedules(plans, questions, audit)) return false;
    const changed = new Set(plans.map(p => p.task.id));
    set(state => ({
      tasks: [...state.tasks.filter(t => !changed.has(t.id)), ...plans.map(p => p.task)],
      workmap: [...state.workmap.filter(e => !changed.has(e.task_id)), ...plans.flatMap(p => p.entries)],
    }));
    return true;
  },

  rescheduleTask: async (plans, startDate, reason) => {
    if (plans.length === 0) return false;
    const { reports, settings, tasks, workmap } = get();
    const pending = plans[0].task;
    const workload = buildWorkload(reports, settings, tasks, workmap);
    const review = reviewSchedules(tasks, workmap, workload, plans);
    const late = checkLateAssignment(startDate, pending.deadline, now(), useLanguage.getState().lang, pending.type).isDeadlineTooTight;
    if ((review.requiresOverride || late) && !reason?.trim()) return false;
    const excess = Math.max(0, ...review.overloadedDates.map(d => review.minutesByDate[d] - MAX_LU_PER_DAY * MINUTES_PER_LU));
    const weekly = review.overloadedWeeks.length > 0;
    const weekNotes = review.overloadedWeeks.map(week => fill('Tuần {week} vượt giới hạn ({lu}/25 LU thực tế).',
      { week, lu: (review.minutesByWeek[week] / MINUTES_PER_LU).toFixed(2) }, useLanguage.getState().lang));
    const audit = reason?.trim() ? {
      reason: [reason.trim(), ...weekNotes].join(' '),
      severity: (weekly || late || excess > 30 ? 'critical' : 'soft') as 'critical' | 'soft',
      excess_minutes: Math.ceil(excess),
    } : undefined;
    const saved = await persistTaskReschedule(plans, audit);
    if (saved !== true) return saved;
    const changed = new Set(plans.map(p => p.task.id));
    set(state => ({
      tasks: [...state.tasks.filter(t => !changed.has(t.id)), ...plans.map(p => p.task)],
      workmap: [...state.workmap.filter(e => !changed.has(e.task_id)), ...plans.flatMap(p => p.entries)],
    }));
    return true;
  },
}));
