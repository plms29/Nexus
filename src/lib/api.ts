import { supabase } from './supabase';
import type { Schedule, TimeReport } from './engine/workload';
import { AuditLog, ClassTrack, Task, WorkmapEntry } from './engine/types';
import { DEFAULT_CLASS_ID, normalizeClassId } from './class-utils';
import type { Test15Config, Test15PracticeTest } from './test15';

export interface QuestionItem {
  id?: string;
  task_id?: string | null;
  package_id?: string | null;
  question_text: string;
  options: string[];
  correct_answer: string;
  level: 'l1' | 'l2' | 'l3' | 'l4';
  explanation?: string;
  image_url?: string | null;
}

export const QUESTION_IMAGE_BUCKET = 'question-images';
export const MAX_QUESTION_IMAGE_BYTES = 5 * 1024 * 1024; // 5MB

/** Upload ảnh minh họa cho câu hỏi lên Supabase Storage, trả về public URL */
export async function uploadQuestionImage(file: File): Promise<{ success: boolean; url?: string; error?: string }> {
  if (!file.type.startsWith('image/')) {
    return { success: false, error: 'Chỉ hỗ trợ file ảnh (PNG, JPG, WEBP...).' };
  }
  if (file.size > MAX_QUESTION_IMAGE_BYTES) {
    return { success: false, error: 'Ảnh vượt quá 5MB, vui lòng chọn ảnh nhỏ hơn.' };
  }

  const ext = (file.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '');
  const path = `questions/${crypto.randomUUID()}.${ext || 'png'}`;

  const { error } = await supabase.storage
    .from(QUESTION_IMAGE_BUCKET)
    .upload(path, file, { cacheControl: '3600', upsert: false, contentType: file.type });

  if (error) return { success: false, error: error.message };

  const { data } = supabase.storage.from(QUESTION_IMAGE_BUCKET).getPublicUrl(path);
  return { success: true, url: data.publicUrl };
}

export interface QuestionPackage {
  id: string;
  title: string;
  subject: string;
  grade_class: string;
  description?: string;
  created_at?: string;
  questions_count?: number;
}

export async function fetchTeacherProfile(userId: string) {
  const { data, error } = await supabase
    .from('teacher_profiles')
    .select('id, name, subject_group, classes, subjects')
    .eq('id', userId)
    .single();
    
  if (error) {
    console.warn('Error fetching teacher profile:', error.message);
    return null;
  }
  return data;
}

export async function fetchStudentProfile(userId: string) {
  try {
    const { data, error } = await supabase
      .from('users')
      .select('name, class_id, school, province, avatar')
      .eq('id', userId)
      .maybeSingle();

    if (data && data.name && data.class_id && data.school && data.province) {
      return {
        name: data.name || '',
        classId: normalizeClassId(data.class_id) || DEFAULT_CLASS_ID,
        school: data.school || 'THPT Chuyên Lê Quý Đôn',
        province: data.province || 'Đà Nẵng',
        avatar: data.avatar || 'https://api.dicebear.com/7.x/adventurer/svg?seed=Felix&backgroundColor=b6e3f4',
        isOnboarded: true
      };
    }

    const { data: { user } } = await supabase.auth.getUser();
    const metaClassId = normalizeClassId(user?.user_metadata?.class_id);
    if (user?.id === userId && data?.name && metaClassId) {
      return {
        name: data.name,
        classId: metaClassId,
        school: data.school || user.user_metadata?.school || 'THPT Chuyên Lê Quý Đôn',
        province: data.province || user.user_metadata?.province || 'Đà Nẵng',
        avatar: data.avatar || user.user_metadata?.avatar || 'https://api.dicebear.com/7.x/adventurer/svg?seed=Felix&backgroundColor=b6e3f4',
        isOnboarded: true,
      };
    }
  } catch (err) {
    console.warn('Could not fetch student profile from database:', err);
  }
  return null;
}

export async function saveStudentProfile(userId: string, profile: { name: string; classId: string; school: string; province: string; avatar: string }) {
  const { data: { user } } = await supabase.auth.getUser();
  const email = user?.email;
  if (!email) throw new Error('Không tìm thấy email tài khoản.');

  const normalizedClassId = normalizeClassId(profile.classId);

  const { error } = await supabase
    .from('users')
    .upsert({
      id: userId,
      email,
      name: profile.name,
      class_id: normalizedClassId,
      school: profile.school,
      province: profile.province,
      avatar: profile.avatar,
      role: 'student',
    }, { onConflict: 'id' });

  if (error) {
    const isSchemaIssue =
      error.message.includes('schema cache') ||
      error.message.includes('column') ||
      error.message.includes('uuid');

    if (isSchemaIssue) {
      const fallbacks: Record<string, string>[] = [
        { id: userId, email, name: profile.name, role: 'student', school: profile.school, province: profile.province },
        { id: userId, email, name: profile.name, role: 'student' },
      ];
      let saved = false;
      for (const payload of fallbacks) {
        const { error: fallbackError } = await supabase.from('users').upsert(payload, { onConflict: 'id' });
        if (!fallbackError) { saved = true; break; }
      }
      if (!saved) throw new Error(error.message);
    } else {
      throw new Error(error.message);
    }
  }

  const { error: authError } = await supabase.auth.updateUser({
    data: {
      name: profile.name,
      class_id: normalizedClassId,
      school: profile.school,
      province: profile.province,
      avatar: profile.avatar,
    },
  });
  if (authError) throw new Error(authError.message);
}

export async function fetchTasks(classId?: string) {
  let query = supabase.from('tasks').select('*, questions(level)');
  const normalizedClassId = normalizeClassId(classId);
  if (normalizedClassId) {
    query = query.eq('class_id', normalizedClassId);
  }
  
  const joined = await query;
  let rows = joined.data;
  if (joined.error) {
    let fallback = supabase.from('tasks').select('*');
    if (normalizedClassId) fallback = fallback.eq('class_id', normalizedClassId);
    rows = (await fallback).data;
    const quizzes = (rows ?? []).filter(row => row.type === 'quiz');
    // Bound the URL and page through all levels before treating a quiz's CDC as known.
    for (let i = 0; i < quizzes.length; i += 50) {
      const batch = quizzes.slice(i, i + 50);
      const levels = new Map<string, { level: string }[]>(batch.map(row => [row.id, []]));
      for (let offset = 0; ; offset += 500) {
        const { data, error } = await supabase.from('questions').select('task_id, level')
          .in('task_id', [...levels.keys()]).order('id').range(offset, offset + 499);
        if (error) break;
        for (const q of data) levels.get(q.task_id)?.push({ level: q.level });
        if (data.length < 500) {
          for (const row of batch) row.questions = levels.get(row.id);
          break;
        }
      }
    }
  }
  const data = rows ?? [];
  
  return (data as Record<string, unknown>[]).map((d) => ({
    id: d.id,
    title: d.title,
    type: d.type,
    class_id: normalizeClassId(String(d.class_id ?? '')),
    subject_id: d.subject_id,
    deadline: d.deadline,
    isGroup: d.is_group,
    is_optional: d.is_optional ?? false,
    questions: d.questions,
    topic: d.topic,
    learning_objectives: d.learning_objectives,
    outline: d.outline || [],
    essay_steps: d.essay_steps || [],
    is_outline_approved: d.is_outline_approved || false,
    teacher_name: d.teacher_name ?? null,
    demo: d.demo ?? undefined,
    student_groups: d.student_groups ?? null,
  })) as unknown as Task[];
}

export async function fetchWorkmap(classId?: string) {
  const normalizedClassId = normalizeClassId(classId);
  try {
    let query = supabase.from('workmap_entries').select('*, tasks!inner(class_id)');
    if (normalizedClassId) {
      query = query.eq('tasks.class_id', normalizedClassId);
    }

    const { data, error } = await query;
    if (!error && data) {
      return (data as Record<string, unknown>[]).map((d) => ({
        date: d.date,
        subject_group: d.subject_group,
        minutes: Number(d.minutes),
        lu: Number(d.lu),
        task_id: d.task_id,
        step_name: d.step_name,
      })) as WorkmapEntry[];
    }
  } catch (e) {}

  // Fallback: fetch all workmap entries directly
  const { data, error } = await supabase.from('workmap_entries').select('*');
  if (error || !data) {
    console.warn('Supabase workmap fetch fallback:', error?.message);
    return [];
  }

  return (data as Record<string, unknown>[]).map((d) => ({
    date: d.date,
    subject_group: d.subject_group,
    minutes: Number(d.minutes),
    lu: Number(d.lu),
    task_id: d.task_id,
    step_name: d.step_name,
  })) as WorkmapEntry[];
}

export async function saveScheduledTask(task: Task, entries: WorkmapEntry[]) {
  const normalizedClassId = normalizeClassId(task.class_id) || DEFAULT_CLASS_ID;
  const { data: { user } } = await supabase.auth.getUser();
  const insertPayload: Record<string, unknown> = {
    id: task.id,
    title: task.title,
    type: task.type,
    class_id: normalizedClassId,
    subject_id: task.subject_id,
    deadline: task.deadline,
    is_group: task.isGroup,
    outline: task.outline || [],
    essay_steps: task.essay_steps || [],
    is_outline_approved: task.is_outline_approved || false,
    teacher_name: task.teacher_name ?? user?.user_metadata?.name ?? null,
    student_groups: task.student_groups ?? null,
    ...(task.is_optional && { is_optional: true }),
  };

  let taskData: Record<string, unknown> | null = null;
  const { data, error: initialTaskError } = await supabase
    .from('tasks')
    .insert(insertPayload)
    .select()
    .single();
  let taskError = initialTaskError;

  if (taskError) {
    console.warn('Initial task insert warning:', taskError.message);
    // If Supabase schema lacks the new columns (essay_steps/outline/is_outline_approved), retry without them
    if (!task.is_optional && (taskError.message?.includes('column') || taskError.message?.includes('schema cache'))) {
      const fallbackPayload = {
        id: task.id,
        title: task.title,
        type: task.type,
        class_id: normalizedClassId,
        subject_id: task.subject_id,
        deadline: task.deadline,
        is_group: task.isGroup,
      };
      const retryRes = await supabase
        .from('tasks')
        .insert(fallbackPayload)
        .select()
        .single();

      taskData = retryRes.data;
      taskError = retryRes.error;
    }
  } else {
    taskData = data;
  }

  if (taskError || !taskData) {
    console.error('Error inserting task:', taskError?.message);
    return { success: false, error: taskError };
  }

  if (entries.length > 0) {
    const entriesToInsert = entries.map(e => ({
      date: e.date,
      subject_group: e.subject_group,
      minutes: e.minutes,
      lu: e.lu,
      task_id: taskData.id,
      step_name: e.step_name,
    }));

    const { error: entriesError } = await supabase
      .from('workmap_entries')
      .insert(entriesToInsert);

    if (entriesError) {
      await deleteTaskFromDb(task.id);
      console.error('Error inserting workmap entries:', entriesError.message);
      return { success: false, error: entriesError };
    }
  }

  return { success: true, task: taskData };
}

export async function updateTaskInDb(taskId: string, updates: Partial<Task>) {
  const payload: Record<string, unknown> = {};
  if (updates.title !== undefined) payload.title = updates.title;
  if (updates.class_id !== undefined) payload.class_id = normalizeClassId(updates.class_id) || DEFAULT_CLASS_ID;
  if (updates.subject_id !== undefined) payload.subject_id = updates.subject_id;
  if (updates.deadline !== undefined) payload.deadline = updates.deadline;
  if (updates.isGroup !== undefined) payload.is_group = updates.isGroup;
  if (updates.is_optional !== undefined) payload.is_optional = updates.is_optional;
  if (updates.type !== undefined) payload.type = updates.type;

  const { data, error } = await supabase
    .from('tasks')
    .update(payload)
    .eq('id', taskId)
    .select()
    .single();

  if (error) {
    console.error('Error updating task:', error.message);
    return { success: false, error };
  }
  return { success: true, data };
}

export async function deleteTaskFromDb(taskId: string) {
  const { error } = await supabase
    .from('tasks')
    .delete()
    .eq('id', taskId);

  if (error) {
    console.error('Error deleting task:', error.message);
    return { success: false, error };
  }
  return { success: true };
}

export async function fetchQuestionsForTask(taskId: string): Promise<QuestionItem[]> {
  const { data, error } = await supabase
    .from('questions')
    .select('*')
    .eq('task_id', taskId);

  if (error) {
    console.warn('Error fetching questions:', error.message);
    return [];
  }
  return data as QuestionItem[];
}

export async function saveQuestionInDb(question: QuestionItem) {
  if (question.id) {
    const { data, error } = await supabase
      .from('questions')
      .update({
        question_text: question.question_text,
        options: question.options,
        correct_answer: question.correct_answer,
        level: question.level,
        explanation: question.explanation,
        image_url: question.image_url ?? null,
      })
      .eq('id', question.id)
      .select()
      .single();

    if (error) return { success: false, error };
    return { success: true, data };
  } else {
    const { data, error } = await supabase
      .from('questions')
      .insert({
        task_id: question.task_id,
        package_id: question.package_id,
        question_text: question.question_text,
        options: question.options,
        correct_answer: question.correct_answer,
        level: question.level,
        explanation: question.explanation,
        image_url: question.image_url ?? null,
      })
      .select()
      .single();

    if (error) return { success: false, error };
    return { success: true, data };
  }
}

export async function deleteQuestionFromDb(questionId: string) {
  const { error } = await supabase
    .from('questions')
    .delete()
    .eq('id', questionId);

  if (error) return { success: false, error };
  return { success: true };
}

/* Audit Log API — nhật ký ghi đè cảnh báo quá tải */

export async function saveAuditLog(log: Omit<AuditLog, 'id' | 'timestamp'>) {
  const { data: { user } } = await supabase.auth.getUser();

  const { data, error } = await supabase
    .from('audit_logs')
    .insert({
      task_id: log.task_id,
      task_title: log.task_title,
      teacher_id: user?.id ?? null,
      teacher_name: log.teacher_name || user?.user_metadata?.name || null,
      class_id: normalizeClassId(log.class_id) || null,
      subject_id: log.subject_id || null,
      reason: log.reason,
      severity: log.severity,
      excess_minutes: log.excess_minutes ?? null,
      deadline: log.deadline || null,
    })
    .select()
    .single();

  if (error) {
    console.error('Error saving audit log:', error.message);
    return { success: false, error };
  }
  return { success: true, data };
}

export async function fetchAuditLogs(classId?: string): Promise<AuditLog[]> {
  let query = supabase.from('audit_logs').select('*').order('created_at', { ascending: false });

  const normalizedClassId = normalizeClassId(classId);
  if (normalizedClassId) query = query.eq('class_id', normalizedClassId);

  const { data, error } = await query;
  if (error) {
    console.warn('Error fetching audit logs:', error.message);
    return [];
  }

  return ((data || []) as Record<string, unknown>[]).map((d) => ({
    id: String(d.id ?? ''),
    timestamp: String(d.created_at ?? ''),
    task_id: String(d.task_id ?? ''),
    task_title: String(d.task_title ?? ''),
    teacher_id: String(d.teacher_id ?? ''),
    teacher_name: String(d.teacher_name ?? ''),
    class_id: String(d.class_id ?? ''),
    subject_id: String(d.subject_id ?? ''),
    reason: String(d.reason ?? ''),
    severity: d.severity as 'soft' | 'critical',
    excess_minutes: d.excess_minutes != null ? Number(d.excess_minutes) : undefined,
    deadline: String(d.deadline ?? ''),
  }));
}

/* Question Packages API */

export async function fetchQuestionPackages(): Promise<QuestionPackage[]> {
  const { data: pkgs, error: pkgErr } = await supabase
    .from('question_packages')
    .select('*')
    .order('created_at', { ascending: false });

  if (pkgErr) {
    console.warn('Error fetching question_packages:', pkgErr.message);
    return [];
  }

  // Fetch question counts for each package
  const { data: questions, error: qErr } = await supabase
    .from('questions')
    .select('package_id');

  const countMap: Record<string, number> = {};
  if (!qErr && questions) {
    (questions as Array<{ package_id?: string | null }>).forEach((q) => {
      if (q.package_id) {
        countMap[q.package_id] = (countMap[q.package_id] || 0) + 1;
      }
    });
  }

  return (pkgs as Array<Record<string, unknown>>).map((p) => ({
    id: String(p.id),
    title: String(p.title ?? ''),
    subject: String(p.subject ?? ''),
    grade_class: String(p.grade_class ?? ''),
    description: p.description ? String(p.description) : undefined,
    created_at: p.created_at ? String(p.created_at) : undefined,
    questions_count: countMap[String(p.id)] || 0,
  }));
}

export async function createQuestionPackage(pkg: { title: string; subject: string; grade_class: string; description?: string }) {
  const { data, error } = await supabase
    .from('question_packages')
    .insert({
      title: pkg.title,
      subject: pkg.subject,
      grade_class: pkg.grade_class,
      description: pkg.description || '',
    })
    .select()
    .single();

  if (error) {
    console.error('Error creating package:', error.message);
    return { success: false, error };
  }
  return { success: true, data: data as QuestionPackage };
}

export async function deleteQuestionPackage(packageId: string) {
  const { error } = await supabase
    .from('question_packages')
    .delete()
    .eq('id', packageId);

  if (error) {
    console.error('Error deleting package:', error.message);
    return { success: false, error };
  }
  return { success: true };
}

export async function fetchQuestionsForPackage(packageId: string): Promise<QuestionItem[]> {
  const { data, error } = await supabase
    .from('questions')
    .select('*')
    .eq('package_id', packageId)
    .order('created_at', { ascending: true });

  if (error) {
    console.warn('Error fetching questions for package:', error.message);
    return [];
  }
  return data as QuestionItem[];
}

export async function fetchCalibration(classId?: string) {
  let tracks = supabase.from('class_settings').select('class_id, track');
  if (classId) tracks = tracks.eq('class_id', normalizeClassId(classId));
  const [trackResult, optionalColumn] = await Promise.all([
    tracks, supabase.from('tasks').select('is_optional').limit(0),
  ]);
  const settings: Record<string, ClassTrack> = {};
  for (const row of trackResult.data ?? []) settings[normalizeClassId(row.class_id)] = row.track;

  const reports: TimeReport[] = [];
  // PostgREST caps page size; partial class samples would bias K-class.
  for (let offset = 0; ; offset += 500) {
    let query = supabase.from('time_reports').select('*').order('id').range(offset, offset + 499);
    if (classId) query = query.eq('class_id', normalizeClassId(classId));
    const { data, error } = await query;
    if (error) return { settings, reports: [], schemaWarning: true };
    reports.push(...data);
    if (data.length < 500) break;
  }
  return { settings, reports, schemaWarning: Boolean(trackResult.error || optionalColumn.error) };
}

export async function saveClassTrack(classId: string, track: ClassTrack) {
  const { error } = await supabase.from('class_settings').upsert({
    class_id: normalizeClassId(classId), track, updated_at: new Date().toISOString(),
  }, { onConflict: 'class_id' });
  return !error;
}

export async function saveTimeReport(report: TimeReport) {
  const { error } = await supabase.from('time_reports').upsert({
    ...report, class_id: normalizeClassId(report.class_id),
  }, { onConflict: 'class_id,task_key,student_name' });
  return !error;
}

export type OverrideAudit = Pick<AuditLog, 'reason' | 'severity' | 'excess_minutes'>;

export async function persistSchedules(plans: Schedule[], questions: QuestionItem[], audit?: OverrideAudit) {
  const { error } = await supabase.rpc('save_workload_plan', { plans, quiz: questions, audit: audit ?? null });
  if (!error) return true;
  // Older demo installations can still assign ordinary tasks with the existing schema.
  const [{ task, entries }] = plans;
  if (error.code !== 'PGRST202' || plans.length !== 1 || task.is_optional) return false;
  if (!(await saveScheduledTask(task, entries)).success) return false;
  for (const question of questions) {
    const result = await saveQuestionInDb({ ...question, id: undefined, package_id: null, task_id: task.id });
    if (!result.success) {
      await deleteTaskFromDb(task.id);
      return false;
    }
  }
  if (audit && !(await saveAuditLog({ ...audit, task_id: task.id, task_title: task.title,
    class_id: task.class_id, subject_id: task.subject_id, deadline: task.deadline })).success) {
    await deleteTaskFromDb(task.id);
    return false;
  }
  return true;
}

/**
 * Atomically update an existing task (e.g., moving a 15-minute test date) and replace its workmap entries.
 */
export async function persistTaskReschedule(plans: Schedule[], audit?: OverrideAudit) {
  if (plans.length === 0) return false;
  const { error } = await supabase.rpc('update_workload_plan', { plans, audit: audit ?? null });
  if (!error) return true;
  return error.code === 'PGRST202' || error.code === '42883' ? 'missingMigration' as const : false;
}

/**
 * Áp dụng trực tiếp một đề xuất can thiệp CDC lên Supabase (ưu tiên RPC nguyên tử,
 * nếu RPC không khả dụng thì cập nhật trực tiếp bảng tasks + workmap_entries trên Supabase).
 */
export async function persistInterventionPlan(plan: Schedule, audit?: OverrideAudit): Promise<boolean> {
  const rpcResult = await persistTaskReschedule([plan], audit);
  if (rpcResult === true) return true;

  const { task, entries } = plan;
  const { error: taskErr } = await supabase
    .from('tasks')
    .update({
      deadline: task.deadline,
      is_group: task.isGroup,
      is_optional: Boolean(task.is_optional),
      student_groups: task.student_groups ?? null,
    })
    .eq('id', task.id);
  if (taskErr) {
    console.error('persistInterventionPlan task update error:', taskErr.message);
    return false;
  }

  const { error: delErr } = await supabase.from('workmap_entries').delete().eq('task_id', task.id);
  if (delErr) {
    console.error('persistInterventionPlan delete entries error:', delErr.message);
    return false;
  }

  if (entries.length > 0) {
    const { error: insErr } = await supabase.from('workmap_entries').insert(
      entries.map(e => ({
        task_id: task.id,
        date: e.date,
        subject_group: e.subject_group,
        minutes: e.minutes,
        lu: e.lu,
        step_name: e.step_name ?? null,
      }))
    );
    if (insErr) {
      console.error('persistInterventionPlan insert entries error:', insErr.message);
      return false;
    }
  }

  if (audit) {
    await saveAuditLog({
      ...audit,
      task_id: task.id,
      task_title: task.title,
      class_id: task.class_id,
      subject_id: task.subject_id,
      deadline: task.deadline,
    });
  }
  return true;
}

/* 15-Minute Test API (graceful if migration 20261203100000_test15.sql is not yet applied) */

function isMissingSchemaError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const code = error.code || '';
  const msg = (error.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === '42703' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('schema cache') ||
    msg.includes('could not find the table')
  );
}

export async function saveTest15Config(
  config: Test15Config,
  lang: 'vi' | 'en' = 'vi'
): Promise<{
  success: boolean;
  missingSchema?: boolean;
  error?: string;
}> {
  try {
    const res = await fetch('/api/test15/config', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-lang': lang,
      },
      body: JSON.stringify({
        task_id: config.task_id,
        source_type: config.source_type,
        source_filename: config.source_filename ?? null,
        source_text: config.source_text ?? null,
        source_pdf_base64: config.source_pdf_base64 ?? null,
        desired_format: config.desired_format || '',
        focus_notes: config.focus_notes || '',
        lang,
      }),
    });

    const data = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      missingSchema?: boolean;
      error?: string;
    };

    if (!res.ok || !data.success) {
      return {
        success: false,
        missingSchema: Boolean(data.missingSchema),
        error: data.error || `HTTP ${res.status}`,
      };
    }
    return { success: true };
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Unknown error' };
  }
}

export async function fetchTest15Config(taskId: string): Promise<{
  config: Test15Config | null;
  missingSchema?: boolean;
}> {
  try {
    const { data, error } = await supabase
      .from('test15_configs')
      .select('task_id, source_type, source_filename, source_text, desired_format, focus_notes, created_at, updated_at')
      .eq('task_id', taskId)
      .maybeSingle();

    if (error) {
      if (isMissingSchemaError(error)) return { config: null, missingSchema: true };
      return { config: null };
    }
    return { config: (data as Test15Config | null) ?? null };
  } catch {
    return { config: null };
  }
}

export async function fetchTest15PracticeTests(taskId: string, studentName: string): Promise<{
  tests: Test15PracticeTest[];
  missingSchema?: boolean;
}> {
  // shortcut: client-side student_name filter without auth/RLS (science-fair demo scope).
  const trimmedStudent = (studentName || '').trim();
  if (!trimmedStudent) {
    return { tests: [] };
  }

  try {
    const { data, error } = await supabase
      .from('test15_practice_tests')
      .select('*')
      .eq('task_id', taskId)
      .eq('student_name', trimmedStudent)
      .order('created_at', { ascending: false })
      .limit(20);

    if (error) {
      if (isMissingSchemaError(error)) return { tests: [], missingSchema: true };
      return { tests: [] };
    }

    const tests: Test15PracticeTest[] = ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
      id: String(row.id ?? ''),
      task_id: String(row.task_id ?? ''),
      student_name: String(row.student_name ?? ''),
      title: String(row.title ?? ''),
      durationSeconds: Number(row.duration_seconds) || 900,
      questions: Array.isArray(row.questions) ? row.questions : [],
      missingTopics: Array.isArray(row.missing_topics) ? row.missing_topics : [],
      score: row.score != null ? Number(row.score) : null,
      total_questions: row.total_questions != null ? Number(row.total_questions) : null,
      submitted_at: row.submitted_at ? String(row.submitted_at) : null,
      created_at: row.created_at ? String(row.created_at) : undefined,
    }));
    return { tests };
  } catch {
    return { tests: [] };
  }
}

export async function saveTest15PracticeTest(
  taskId: string,
  studentName: string,
  test: Test15PracticeTest
): Promise<{ success: boolean; id?: string; createdAt?: string; missingSchema?: boolean }> {
  try {
    const { data, error } = await supabase
      .from('test15_practice_tests')
      .insert({
        task_id: taskId,
        student_name: studentName.trim(),
        title: test.title,
        duration_seconds: test.durationSeconds,
        questions: test.questions,
        missing_topics: test.missingTopics,
      })
      .select('id, created_at')
      .single();

    if (error) {
      if (isMissingSchemaError(error)) return { success: false, missingSchema: true };
      return { success: false };
    }
    return {
      success: true,
      id: data?.id ? String(data.id) : undefined,
      createdAt: data?.created_at ? String(data.created_at) : undefined,
    };
  } catch {
    return { success: false };
  }
}

export async function updateTest15PracticeTestScore(
  practiceTestId: string,
  score: number | null,
  totalQuestions: number | null,
  studentName: string,
  submittedAt: string
): Promise<{ success: boolean; missingSchema?: boolean }> {
  // shortcut: demo-only client score write without server-side grading or auth.
  try {
    let query = supabase
      .from('test15_practice_tests')
      .update({
        score,
        total_questions: totalQuestions,
        submitted_at: submittedAt,
      })
      .eq('id', practiceTestId);

    const trimmedStudent = (studentName || '').trim();
    if (trimmedStudent) {
      query = query.eq('student_name', trimmedStudent);
    }

    const { data, error } = await query.select('id').maybeSingle();

    if (error) {
      if (isMissingSchemaError(error)) return { success: false, missingSchema: true };
      return { success: false };
    }
    return { success: Boolean(data) };
  } catch {
    return { success: false };
  }
}
