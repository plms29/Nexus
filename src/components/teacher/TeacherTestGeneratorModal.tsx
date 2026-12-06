'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { addDays, format } from 'date-fns';
import {
  AlertCircle,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  FileText,
  Loader2,
  Printer,
  RefreshCw,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import clsx from 'clsx';
import { useLanguage, useTranslate } from '@/lib/i18n';
import { useStore } from '@/store/useStore';
import { useWorkload } from '@/store/useWorkload';
import { saveTest15Config } from '@/lib/api';
import { normalizeClassId } from '@/lib/class-utils';
import { now } from '@/lib/demo-clock';
import { TEST15_THEORY_MINUTES } from '@/lib/engine/calculator';
import { buildExistingMinutesByDate } from '@/lib/engine/step-scheduler';
import { getSubjectKey } from '@/lib/engine/subject-group';
import { scheduleSteps, test15StudyDates } from '@/lib/engine/workload';
import type { Task } from '@/lib/engine/types';
import type { Test15PracticeTest } from '@/lib/test15';
import {
  MATH_TEST15_DEFAULT_FORMAT,
  MATH_TEST15_FOCUS_NOTES,
  MATH_WORKMAP_TRAINING_MATERIAL,
  formatShortDate,
} from '@/lib/test15-presets';

export interface TeacherTestGeneratorProps {
  isOpen: boolean;
  onClose: () => void;
  taskId?: string;
  subjectId: string;
  classId?: string;
  title?: string;
  testDate?: string;
  initialFormat?: string;
  initialFocusNotes?: string;
  initialSourceText?: string;
  uploadedFile?: File | null;
}

export const TeacherTestGeneratorModal: React.FC<TeacherTestGeneratorProps> = ({
  isOpen,
  onClose,
  taskId,
  subjectId,
  classId = '12/22',
  title = '',
  testDate = '',
  initialFormat = '',
  initialFocusNotes = '',
  initialSourceText = '',
  uploadedFile = null,
}) => {
  const tr = useTranslate();
  const lang = useLanguage(s => s.lang);
  const { classes, tasks, teacherProfile, autoScheduleTask } = useStore();
  const workload = useWorkload();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const headingId = useId();
  const isMath = getSubjectKey(subjectId) === 'toan';

  const defaultAssignDate = testDate || format(addDays(now(), 3), 'yyyy-MM-dd');
  const [assignClassId, setAssignClassId] = useState(classId || classes[0] || '12/22');
  const [assignTestDate, setAssignTestDate] = useState(defaultAssignDate);
  const [assigning, setAssigning] = useState(false);
  const [assignError, setAssignError] = useState<string | null>(null);
  const [assignedInfo, setAssignedInfo] = useState<{ title: string; classId: string; testDate: string } | null>(null);

  const [desiredFormat, setDesiredFormat] = useState(
    initialFormat || (isMath ? MATH_TEST15_DEFAULT_FORMAT : '10 câu trắc nghiệm + 2 câu tự luận ngắn')
  );
  const [focusNotes, setFocusNotes] = useState(
    initialFocusNotes || (isMath ? MATH_TEST15_FOCUS_NOTES : '')
  );
  const [sourceText, setSourceText] = useState(
    initialSourceText || (isMath && !taskId ? MATH_WORKMAP_TRAINING_MATERIAL : '')
  );
  const [useMathBank, setUseMathBank] = useState(isMath && !initialSourceText && !uploadedFile);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [generatedTest, setGeneratedTest] = useState<Test15PracticeTest | null>(null);
  const [sourceMode, setSourceMode] = useState<'gemini' | 'preset' | null>(null);
  const [showAnswers, setShowAnswers] = useState(true);

  const modalSyncKey = isOpen
    ? `${initialFormat || ''}|${initialFocusNotes || ''}|${initialSourceText || ''}|${uploadedFile?.name || ''}|${isMath}|${taskId || ''}|${classId}|${testDate}`
    : '';
  const [prevModalSyncKey, setPrevModalSyncKey] = useState<string>(modalSyncKey);
  if (isOpen && modalSyncKey !== prevModalSyncKey) {
    setPrevModalSyncKey(modalSyncKey);
    setDesiredFormat(initialFormat || (isMath ? MATH_TEST15_DEFAULT_FORMAT : '10 câu trắc nghiệm + 2 câu tự luận ngắn'));
    setFocusNotes(initialFocusNotes || (isMath ? MATH_TEST15_FOCUS_NOTES : ''));
    setSourceText(initialSourceText || (isMath && !taskId ? MATH_WORKMAP_TRAINING_MATERIAL : ''));
    setUseMathBank(isMath && !initialSourceText && !uploadedFile);
    setAssignClassId(classId || classes[0] || '12/22');
    setAssignTestDate(testDate || format(addDays(now(), 3), 'yyyy-MM-dd'));
    setAssignError(null);
    setAssignedInfo(null);
    setError(null);
  }

  useEffect(() => {
    if (!isOpen) return;
    const el = dialogRef.current;
    if (!el) return;
    if (!el.open) el.showModal();
    return () => {
      if (el.open) el.close();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const studyDates = testDate ? test15StudyDates(testDate) : null;

  const handleGenerate = async () => {
    if (generating) return;
    setGenerating(true);
    setError(null);

    try {
      let res: Response;
      if (uploadedFile && !taskId) {
        const formData = new FormData();
        formData.append('mode', 'teacher');
        formData.append('subject', subjectId);
        formData.append('classId', classId);
        formData.append('title', title || `Kiểm tra 15 phút ${subjectId}`);
        formData.append('desiredFormat', desiredFormat.trim());
        formData.append('focusNotes', focusNotes.trim());
        formData.append('lang', lang);
        formData.append('variantSeed', crypto.randomUUID());
        formData.append('file', uploadedFile);
        res = await fetch('/api/test15/generate', {
          method: 'POST',
          headers: { 'x-lang': lang },
          body: formData,
        });
      } else {
        res = await fetch('/api/test15/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-lang': lang },
          body: JSON.stringify({
            mode: 'teacher',
            taskId: taskId || '',
            subject: subjectId,
            classId,
            title: title || `Kiểm tra 15 phút ${subjectId}`,
            desiredFormat: desiredFormat.trim(),
            focusNotes: focusNotes.trim(),
            sourceText: sourceText.trim(),
            useMathWorkmapBank: useMathBank || isMath,
            lang,
            variantSeed: crypto.randomUUID(),
          }),
        });
      }

      const data = (await res.json().catch(() => ({}))) as {
        test?: Test15PracticeTest;
        sourceMode?: 'gemini' | 'preset';
        error?: string;
      };

      if (!res.ok || !data.test) {
        setError(data.error || tr('Không thể tạo đề kiểm tra lúc này. Vui lòng thử lại.'));
        return;
      }

      setGeneratedTest(data.test);
      setSourceMode(data.sourceMode ?? 'gemini');
      setAssignedInfo(null);
      setAssignError(null);
    } catch {
      setError(tr('Không thể kết nối dịch vụ AI lúc này. Vui lòng thử lại.'));
    } finally {
      setGenerating(false);
    }
  };

  const mcqQuestions = generatedTest?.questions.filter(q => q.type === 'mcq') ?? [];
  const essayQuestions = generatedTest?.questions.filter(q => q.type === 'short_answer') ?? [];
  const assignStudyDates = assignTestDate ? test15StudyDates(assignTestDate) : null;
  const selectableClasses = classes.length > 0 ? classes : [assignClassId || '12/22'];

  const handleAssignGeneratedTest = async () => {
    if (!generatedTest || assigning) return;
    setAssigning(true);
    setAssignError(null);

    const targetClass = normalizeClassId(assignClassId) || '12/22';
    const targetDate = assignTestDate || format(addDays(now(), 3), 'yyyy-MM-dd');
    const serializedQuestionsText = [
      sourceText.trim() || (isMath ? MATH_WORKMAP_TRAINING_MATERIAL : ''),
      '',
      `=== ĐỀ ĐÃ DUYỆT: ${generatedTest.title} ===`,
      ...generatedTest.questions.map((q, idx) =>
        `Câu ${idx + 1} (${q.type === 'mcq' ? 'Trắc nghiệm' : 'Tự luận'} - ${q.topic}): ${q.question}${
          q.options.length ? ` | ${q.options.join(' ; ')}` : ''
        } | Đáp án: ${q.correctAnswer}`
      ),
    ]
      .filter(Boolean)
      .join('\n')
      .slice(0, 180000);

    try {
      let finalTaskId = taskId || '';

      if (!finalTaskId) {
        finalTaskId = crypto.randomUUID();
        const todayStr = format(now(), 'yyyy-MM-dd');
        const newTask: Task = {
          id: finalTaskId,
          title: generatedTest.title || title || `Kiểm tra 15 phút ${subjectId}`,
          type: 'test15',
          class_id: targetClass,
          subject_id: subjectId,
          deadline: targetDate,
          isGroup: false,
          teacher_name: teacherProfile?.name ?? null,
        };
        const existingByDate = buildExistingMinutesByDate(
          workload.projected,
          tasks || [],
          t => !t || normalizeClassId(t.class_id) === targetClass
        );
        const plan = scheduleSteps(
          newTask,
          [{ name: tr('Ôn tập kiểm tra 15 phút'), min: TEST15_THEORY_MINUTES, lu: TEST15_THEORY_MINUTES / 30, dayOffset: 0 }],
          todayStr,
          targetDate,
          existingByDate,
          workload
        );
        const scheduledOk = await autoScheduleTask(
          [plan],
          todayStr,
          [],
          `Giao đề kiểm tra 15 phút (${subjectId}) từ Trình tạo đề AI`
        );
        if (!scheduledOk) {
          setAssignError(tr('Không thể lưu lịch bài kiểm tra lên Workmap. Vui lòng thử lại.'));
          return;
        }
      }

      const cfgRes = await saveTest15Config(
        {
          task_id: finalTaskId,
          source_type: 'text',
          source_filename: uploadedFile?.name || null,
          source_text: serializedQuestionsText,
          desired_format: desiredFormat.trim(),
          focus_notes: focusNotes.trim(),
        },
        lang
      );

      if (!cfgRes.success) {
        setAssignError(cfgRes.error || tr('Đã xếp lịch bài kiểm tra nhưng chưa lưu được cấu hình đề ôn tập.'));
        return;
      }

      setAssignedInfo({
        title: generatedTest.title || title || `Kiểm tra 15 phút ${subjectId}`,
        classId: targetClass,
        testDate: targetDate,
      });
    } catch {
      setAssignError(tr('Có lỗi kết nối khi giao đề kiểm tra. Vui lòng thử lại.'));
    } finally {
      setAssigning(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={headingId}
      onCancel={e => {
        e.preventDefault();
        if (!generating) onClose();
      }}
      onClick={e => {
        if (e.target === dialogRef.current && !generating) onClose();
      }}
      className="fixed inset-0 m-auto w-[min(60rem,calc(100vw-2rem))] max-h-[92vh] p-0 bg-transparent border-0 overflow-visible backdrop:bg-slate-900/70 backdrop:backdrop-blur-sm open:flex open:flex-col"
    >
      <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="bg-gradient-to-r from-slate-900 via-blue-900 to-indigo-900 text-white p-5 flex items-start justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-white/10 border border-white/20 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5 text-amber-300" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-[10px] font-black uppercase tracking-wider">
                <span className="px-2 py-0.5 rounded-full bg-amber-400/20 text-amber-200 border border-amber-300/30">
                  {tr('Giáo viên tạo đề kiểm tra AI')}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-blue-500/30 text-blue-100 border border-blue-300/30">
                  {tr(subjectId)} · {tr('Lớp')} {classId}
                </span>
              </div>
              <h2 id={headingId} className="text-lg font-black tracking-tight text-white mt-1 truncate">
                {title || `${tr('Tạo đề kiểm tra 15 phút')} — ${tr(subjectId)}`}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={generating}
            aria-label={tr('Đóng')}
            className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5 flex-1 bg-slate-50/60">
          {/* 2-day auto-gen schedule note */}
          {studyDates && (
            <div className="rounded-2xl bg-blue-50 border border-blue-200 p-3.5 text-xs font-semibold text-blue-950 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-blue-600 shrink-0" />
                <span>
                  {tr('Ngày kiểm tra:')} <strong>{formatShortDate(testDate)}</strong> ·{' '}
                  {tr('Hệ thống tự động đặt lịch & sinh đề ôn tập vào ngày')}{' '}
                  <strong className="text-indigo-700">
                    {formatShortDate(studyDates[0])} &amp; {formatShortDate(studyDates[1])}
                  </strong>{' '}
                  ({tr('trước 2 ngày')}).
                </span>
              </div>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white border border-blue-200 text-blue-800 font-extrabold text-[11px]">
                <Clock className="w-3 h-3" /> 15 {tr('phút')} (900s)
              </span>
            </div>
          )}

          {/* Controls */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4 shadow-2xs">
            {isMath && (
              <div className="rounded-xl bg-indigo-50/80 border border-indigo-200 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="font-semibold text-indigo-950">
                  <strong>{tr('Huấn luyện theo 4 đề Toán Workmap (Vector & Oxyz):')}</strong>{' '}
                  {tr('10 câu trắc nghiệm Nhận biết/Thông hiểu + 2 câu tự luận Vận dụng cùng độ khó.')}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDesiredFormat(MATH_TEST15_DEFAULT_FORMAT);
                    setFocusNotes(MATH_TEST15_FOCUS_NOTES);
                    setSourceText(MATH_WORKMAP_TRAINING_MATERIAL);
                    setUseMathBank(true);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs cursor-pointer"
                >
                  {tr('Nạp chuẩn 4 đề Toán (10 TN + 2 TL)')}
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <label className="space-y-1 text-xs">
                <span className="font-extrabold text-slate-700 uppercase">{tr('Cấu trúc đề (Format)')}</span>
                <input
                  type="text"
                  value={desiredFormat}
                  onChange={e => setDesiredFormat(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-bold text-slate-800 focus:ring-2 focus:ring-blue-500 focus:outline-none"
                />
              </label>

              <label className="space-y-1 text-xs">
                <span className="font-extrabold text-slate-700 uppercase">{tr('Trọng tâm cần nhấn mạnh')}</span>
                <input
                  type="text"
                  value={focusNotes}
                  onChange={e => setFocusNotes(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-semibold text-slate-800 focus:ring-2 focus:ring-blue-500 focus:outline-none"
                />
              </label>
            </div>

            {!uploadedFile && (
              <label className="block space-y-1 text-xs">
                <span className="font-extrabold text-slate-700 uppercase flex items-center justify-between">
                  <span>{tr('Tài liệu nguồn / Đề tham chiếu để AI sinh đề')}</span>
                  {taskId && !sourceText && (
                    <span className="text-[11px] font-semibold text-blue-700 normal-case">
                      {tr('(Đang dùng tài liệu bài giảng đã lưu của bài kiểm tra)')}
                    </span>
                  )}
                </span>
                <textarea
                  rows={4}
                  value={sourceText}
                  onChange={e => setSourceText(e.target.value)}
                  placeholder={tr('Dán nội dung bài giảng hoặc đề mẫu để AI bám sát...')}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 font-medium text-slate-800 focus:ring-2 focus:ring-blue-500 focus:outline-none"
                />
              </label>
            )}

            {error && (
              <div role="alert" className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs font-bold text-rose-700 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <button
                type="button"
                onClick={handleGenerate}
                disabled={generating}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-extrabold text-xs shadow-md flex items-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {generating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    {tr('AI đang tạo đề kiểm tra...')}
                  </>
                ) : generatedTest ? (
                  <>
                    <RefreshCw className="w-4 h-4" />
                    {tr('Tạo đề biến thể khác')}
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    {tr('Tạo đề kiểm tra với AI')}
                  </>
                )}
              </button>

              {generatedTest && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAnswers(v => !v)}
                    className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs cursor-pointer"
                  >
                    {showAnswers ? tr('Ẩn đáp án') : tr('Hiện đáp án & hướng dẫn')}
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    {tr('In đề / Xuất PDF')}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Generated Test Preview */}
          {generatedTest && (
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-5 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                    <BookOpen className="w-5 h-5 text-blue-600" />
                    {generatedTest.title}
                  </h3>
                  <div className="flex flex-wrap items-center gap-2 mt-2 text-[11px] font-bold">
                    <span className="px-2.5 py-0.5 rounded-lg bg-blue-50 text-blue-800 border border-blue-200">
                      {mcqQuestions.length} {tr('câu trắc nghiệm')}
                    </span>
                    <span className="px-2.5 py-0.5 rounded-lg bg-purple-50 text-purple-800 border border-purple-200">
                      {essayQuestions.length} {tr('câu tự luận')}
                    </span>
                    <span className="px-2.5 py-0.5 rounded-lg bg-slate-100 text-slate-700 border border-slate-200">
                      {Math.round(generatedTest.durationSeconds / 60)} {tr('phút')} ({generatedTest.durationSeconds}s)
                    </span>
                    <span className={clsx(
                      'px-2.5 py-0.5 rounded-lg border',
                      sourceMode === 'gemini'
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-indigo-50 text-indigo-800 border-indigo-200'
                    )}>
                      {sourceMode === 'gemini' ? tr('Sinh trực tiếp bằng Gemini AI') : tr('Đề chuẩn hóa từ ngân hàng Workmap')}
                    </span>
                  </div>
                </div>
              </div>

              {/* Part I: MCQ */}
              {mcqQuestions.length > 0 && (
                <section className="space-y-3">
                  <h4 className="text-xs font-black uppercase tracking-wider text-blue-700">
                    {tr('Phần I. Trắc nghiệm')} ({mcqQuestions.length} {tr('câu')} — {tr('Nhận biết & Thông hiểu')})
                  </h4>
                  <div className="space-y-3">
                    {mcqQuestions.map((q, idx) => (
                      <div key={q.id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-black text-slate-900">
                            {tr('Câu')} {idx + 1}. {q.question}
                          </span>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-600 shrink-0">
                            {q.topic} · {q.estimatedSeconds}s
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                          {q.options.map((opt, optIdx) => {
                            const isCorrect = showAnswers && opt.trim().toLowerCase() === q.correctAnswer.trim().toLowerCase();
                            return (
                              <div
                                key={optIdx}
                                className={clsx(
                                  'px-2.5 py-1.5 rounded-lg border font-semibold',
                                  isCorrect
                                    ? 'bg-emerald-50 border-emerald-300 text-emerald-900 font-extrabold flex items-center justify-between gap-1'
                                    : 'bg-white border-slate-200 text-slate-700'
                                )}
                              >
                                <span>{opt}</span>
                                {isCorrect && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                              </div>
                            );
                          })}
                        </div>
                        {showAnswers && (
                          <p className="text-[11px] text-slate-600 bg-white rounded-lg p-2 border border-slate-100">
                            <strong>{tr('Hướng dẫn:')}</strong> {q.explanation}{' '}
                            <span className="text-slate-400">({q.source})</span>
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Part II: Short Answer / Essay */}
              {essayQuestions.length > 0 && (
                <section className="space-y-3">
                  <h4 className="text-xs font-black uppercase tracking-wider text-purple-700">
                    {tr('Phần II. Tự luận vận dụng')} ({essayQuestions.length} {tr('câu')})
                  </h4>
                  <div className="space-y-3">
                    {essayQuestions.map((q, idx) => (
                      <div key={q.id} className="rounded-xl border border-purple-200 bg-purple-50/40 p-4 space-y-2 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-black text-slate-900">
                            {tr('Câu')} {idx + 1}. {q.question}
                          </span>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-white border border-purple-200 text-purple-800 shrink-0">
                            {q.topic} · {q.estimatedSeconds}s
                          </span>
                        </div>
                        {showAnswers && (
                          <div className="rounded-lg bg-white border border-purple-100 p-3 space-y-1 text-[11px] text-slate-700">
                            <p>
                              <strong className="text-emerald-800">{tr('Đáp án / Rubric chấm:')}</strong> {q.correctAnswer}
                            </p>
                            <p className="text-slate-600">
                              <strong>{tr('Giải thích chi tiết:')}</strong> {q.explanation}{' '}
                              <span className="text-slate-400">({q.source})</span>
                            </p>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Bottom Assign & Action Bar */}
              <div className="pt-4 border-t border-slate-200 space-y-3 print:hidden">
                {assignError && (
                  <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-bold text-rose-700 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{assignError}</span>
                  </div>
                )}

                {assignedInfo ? (
                  <div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5 text-xs text-emerald-950">
                      <p className="font-black flex items-center gap-1.5 text-sm">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        {taskId
                          ? tr('Đã cập nhật & giao đề kiểm tra cho lớp thành công!')
                          : tr('Đã giao đề kiểm tra lên Workmap của lớp thành công!')}
                      </p>
                      <p className="font-semibold text-emerald-800">
                        {assignedInfo.title} · {tr('Lớp')} {assignedInfo.classId} · {tr('Ngày kiểm tra')} {formatShortDate(assignedInfo.testDate)}
                        {assignStudyDates && (
                          <> ({tr('tự sinh đề ôn')}: {formatShortDate(assignStudyDates[0])} &amp; {formatShortDate(assignStudyDates[1])})</>
                        )}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={onClose}
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs cursor-pointer"
                    >
                      {tr('Hoàn tất & Đóng')}
                    </button>
                  </div>
                ) : (
                  <div className="rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50/70 to-blue-50/40 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-black text-indigo-950 flex items-center gap-1.5">
                        <Send className="w-4 h-4 text-indigo-600" />
                        {taskId
                          ? tr('Gắn & Giao đề kiểm tra này cho bài đã lên lịch')
                          : tr('Giao đề kiểm tra này lên Workmap của lớp')}
                      </p>
                      {assignStudyDates && !taskId && (
                        <span className="text-[11px] font-bold text-indigo-700">
                          {tr('Tự sinh đề ôn trước 2 ngày')}: {formatShortDate(assignStudyDates[0])} &amp; {formatShortDate(assignStudyDates[1])}
                        </span>
                      )}
                    </div>

                    {!taskId && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="space-y-1 text-xs">
                          <span className="font-extrabold text-slate-700">{tr('Lớp nhận bài')}</span>
                          <select
                            value={assignClassId}
                            onChange={e => setAssignClassId(e.target.value)}
                            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800"
                          >
                            {selectableClasses.map(c => (
                              <option key={c} value={c}>{tr('Lớp')} {c}</option>
                            ))}
                          </select>
                        </label>

                        <label className="space-y-1 text-xs">
                          <span className="font-extrabold text-slate-700">{tr('Ngày kiểm tra')}</span>
                          <input
                            type="date"
                            value={assignTestDate}
                            onChange={e => setAssignTestDate(e.target.value)}
                            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800"
                          />
                        </label>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={handleGenerate}
                          disabled={generating || assigning}
                          className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          {tr('Sinh đề mới')}
                        </button>
                        <button
                          type="button"
                          onClick={() => window.print()}
                          className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          {tr('In đề / Xuất PDF')}
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleAssignGeneratedTest()}
                        disabled={assigning}
                        className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-extrabold text-xs shadow-md shadow-emerald-600/20 flex items-center gap-2 cursor-pointer disabled:opacity-60"
                      >
                        {assigning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                        {assigning
                          ? tr('Đang giao bài...')
                          : taskId
                            ? `${tr('Lưu & Giao đề cho lớp')} ${assignClassId}`
                            : `${tr('Giao bài kiểm tra cho lớp')} ${assignClassId}`}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {!generatedTest && !generating && (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center space-y-2 text-xs text-slate-500">
              <FileText className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="font-bold text-slate-700">
                {tr('Bấm "Tạo đề kiểm tra với AI" để sinh đề chuẩn định dạng và xem trước đáp án.')}
              </p>
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
};
