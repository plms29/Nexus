'use client';

import React, { useEffect, useEffectEvent, useId, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  HelpCircle,
  Loader2,
  Play,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import clsx from 'clsx';
import { useLanguage, useTranslate } from '@/lib/i18n';
import { fill } from '@/lib/i18n/translate';
import { useStore } from '@/store/useStore';
import type { Task } from '@/lib/engine/types';
import {
  fetchTest15Config,
  fetchTest15PracticeTests,
  saveTest15PracticeTest,
  updateTest15PracticeTestScore,
} from '@/lib/api';
import {
  TEST15_DURATION_SECONDS,
  type Test15Config,
  type Test15PracticeTest,
  type Test15Question,
} from '@/lib/test15';
import { formatShortDate, getTest15AutoGenWindow } from '@/lib/test15-presets';
import { format } from 'date-fns';
import { now } from '@/lib/demo-clock';
import { TimeReportForm } from './TimeReportForm';

interface StudentTest15ModalProps {
  isOpen: boolean;
  onClose: () => void;
  task: Task | null;
}

function formatTimer(secs: number): string {
  const safe = Math.max(0, secs);
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

function isMcqCorrect(q: Test15Question, chosen: string | undefined): boolean {
  if (q.type !== 'mcq' || !chosen) return false;
  return chosen.trim().toLowerCase() === q.correctAnswer.trim().toLowerCase();
}

function getAttemptExpiryMs(test: Test15PracticeTest): number | null {
  if (test.expiresAt) {
    const parsed = Date.parse(test.expiresAt);
    if (Number.isFinite(parsed)) return parsed;
  }
  if (test.created_at) {
    const created = Date.parse(test.created_at);
    if (Number.isFinite(created)) {
      return created + (test.durationSeconds || TEST15_DURATION_SECONDS) * 1000;
    }
  }
  return null;
}

type AttemptDraft = { answers: Record<string, string>; finishedAt?: string };

function readDraft(id: string | undefined): AttemptDraft | null {
  if (!id) return null;
  try {
    return JSON.parse(sessionStorage.getItem(`test15-draft:${id}`) ?? 'null');
  } catch {
    return null;
  }
}

function writeDraft(id: string | undefined, draft: AttemptDraft | null) {
  if (!id) return;
  try {
    const key = `test15-draft:${id}`;
    if (draft) sessionStorage.setItem(key, JSON.stringify(draft));
    else sessionStorage.removeItem(key);
  } catch {
    // The open attempt still works if browser storage is unavailable.
  }
}

function elapsedMinutes(startedMs: number, expiresMs: number, nowMs: number) {
  return Math.max(0.01, Math.round(Math.max(0, Math.min(nowMs, expiresMs) - startedMs) / 600) / 100);
}

const getNowMs = () => Date.now();

export const StudentTest15Modal: React.FC<StudentTest15ModalProps> = ({
  isOpen,
  onClose,
  task,
}) => {
  const tr = useTranslate();
  const lang = useLanguage(s => s.lang);
  const { studentProfile, addQuizResult } = useStore();

  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const shortAnswerId = useId();

  const [loadingMeta, setLoadingMeta] = useState(false);
  const [config, setConfig] = useState<Test15Config | null>(null);
  const [missingSchema, setMissingSchema] = useState(false);
  const [history, setHistory] = useState<Test15PracticeTest[]>([]);

  const [activeTest, setActiveTest] = useState<Test15PracticeTest | null>(null);
  const [activePracticeTestId, setActivePracticeTestId] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [retaking, setRetaking] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [scoreSave, setScoreSave] = useState<'idle' | 'saving' | 'failed'>('idle');
  const [timeLeft, setTimeLeft] = useState(TEST15_DURATION_SECONDS);
  const [elapsed, setElapsed] = useState(0);

  // Wall-clock attempt timestamps anchored to server created_at / expiresAt so timer throttling cannot extend time.
  const attemptStartedAtMs = useRef<number>(0);
  const attemptExpiresAtMs = useRef<number | null>(null);
  const submittingRef = useRef<boolean>(false);
  const finishedAtRef = useRef<string | null>(null);

  // Manage native modal dialog lifecycle, focus containment, and focus restoration.
  useEffect(() => {
    if (!isOpen || !task) return;
    const element = dialogRef.current;
    if (!element) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    if (!element.open) {
      element.showModal();
    }

    return () => {
      if (element.open) {
        element.close();
      }
      if (previousFocus && previousFocus.isConnected) {
        previousFocus.focus();
      }
    };
  }, [isOpen, task]);

  const [renderNowMs, setRenderNowMs] = useState<number>(0);
  const modalTaskKey = isOpen && task ? `${task.id}|${studentProfile.name || ''}` : '';
  const [prevModalTaskKey, setPrevModalTaskKey] = useState<string>('');
  if (modalTaskKey && modalTaskKey !== prevModalTaskKey) {
    setPrevModalTaskKey(modalTaskKey);
    setLoadingMeta(true);
    setActiveTest(null);
    setActivePracticeTestId(null);
    setGenerateError(null);
    setCurrentIndex(0);
    setAnswers({});
    setIsSubmitted(false);
    setScoreSave('idle');
    setTimeLeft(TEST15_DURATION_SECONDS);
  }

  useEffect(() => {
    if (!isOpen || !task) return;
    let cancelled = false;

    attemptStartedAtMs.current = 0;
    attemptExpiresAtMs.current = null;
    submittingRef.current = false;
    finishedAtRef.current = null;

    Promise.all([
      fetchTest15Config(task.id),
      fetchTest15PracticeTests(task.id, studentProfile.name || ''),
    ]).then(([cfgRes, histRes]) => {
      if (cancelled) return;
      setConfig(cfgRes.config);
      setHistory(prev => [
        ...prev.filter(item => item.id?.startsWith('local-') && item.task_id === task.id && item.student_name === studentProfile.name),
        ...histRes.tests,
      ]);
      setMissingSchema(Boolean(cfgRes.missingSchema || histRes.missingSchema));
      setRenderNowMs(getNowMs());
      setLoadingMeta(false);
    });

    return () => {
      cancelled = true;
    };
  }, [isOpen, task, studentProfile.name]);

  const startAttempt = (
    test: Test15PracticeTest,
    practiceTestId: string | null,
    startedMs: number,
    expiresMs: number
  ) => {
    const remaining = Math.max(0, Math.ceil((expiresMs - getNowMs()) / 1000));
    const draft = readDraft(test.id);
    const finishedAt = draft?.finishedAt ?? null;
    attemptStartedAtMs.current = startedMs;
    attemptExpiresAtMs.current = expiresMs;
    submittingRef.current = false;
    finishedAtRef.current = finishedAt;
    setActiveTest(test);
    setActivePracticeTestId(practiceTestId);
    setCurrentIndex(0);
    setAnswers(draft?.answers ?? {});
    setIsSubmitted(Boolean(finishedAt));
    setScoreSave(finishedAt && practiceTestId ? 'failed' : 'idle');
    setTimeLeft(remaining);
    setElapsed(finishedAt ? elapsedMinutes(startedMs, expiresMs, Date.parse(finishedAt)) : 0);
  };

  const handleGenerateTest = async () => {
    if (!task || generating || retaking) return;
    setGenerating(true);
    setGenerateError(null);

    try {
      const res = await fetch('/api/test15/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-lang': lang,
        },
        body: JSON.stringify({
          taskId: task.id,
          subject: task.subject_id,
          title: task.title,
          classId: task.class_id,
          lang,
          studentName: studentProfile.name || '',
          variantSeed: crypto.randomUUID(),
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        test?: Test15PracticeTest;
        practiceTestId?: string | null;
        createdAt?: string;
        expiresAt?: string;
        missingSchema?: boolean;
        error?: string;
      };

      if (!res.ok || !data.test) {
        if (data.missingSchema) setMissingSchema(true);
        setGenerateError(data.error || tr('Không thể tạo đề thi thử lúc này. Vui lòng thử lại.'));
        return;
      }

      if (data.missingSchema) setMissingSchema(true);
      const duration = data.test.durationSeconds || TEST15_DURATION_SECONDS;
      const nowMs = getNowMs();
      const parsedCreated = data.createdAt ? Date.parse(data.createdAt) : NaN;
      const parsedExpires = data.expiresAt ? Date.parse(data.expiresAt) : NaN;
      const startedMs = Number.isFinite(parsedCreated) ? parsedCreated : nowMs;
      const expiresMs = Number.isFinite(parsedExpires) ? parsedExpires : startedMs + duration * 1000;

      const generated: Test15PracticeTest = {
        ...data.test,
        id: data.practiceTestId ?? `local-${crypto.randomUUID()}`,
        task_id: task.id,
        student_name: studentProfile.name,
        created_at: data.createdAt ?? data.test.created_at ?? new Date(startedMs).toISOString(),
        expiresAt: data.expiresAt ?? new Date(expiresMs).toISOString(),
      };
      setRenderNowMs(nowMs);
      setHistory(prev => [generated, ...prev.filter(item => !generated.id || item.id !== generated.id)]);
      startAttempt(generated, data.practiceTestId ?? null, startedMs, expiresMs);
    } catch {
      setGenerateError(tr('Không thể kết nối dịch vụ AI lúc này. Vui lòng thử lại.'));
    } finally {
      setGenerating(false);
    }
  };

  /** Create a brand-new practice attempt row with a fresh server deadline instead of resetting an old attempt. */
  const handleRetakeAsNewAttempt = async (sourceTest: Test15PracticeTest) => {
    if (!task || generating || retaking) return;
    setRetaking(true);
    setGenerateError(null);

    try {
      const duration = sourceTest.durationSeconds || TEST15_DURATION_SECONDS;
      const saved = await saveTest15PracticeTest(task.id, studentProfile.name || '', sourceTest);
      if (saved.missingSchema) setMissingSchema(true);

      const nowMs = getNowMs();
      const parsedCreated = saved.createdAt ? Date.parse(saved.createdAt) : NaN;
      const startedMs = Number.isFinite(parsedCreated) ? parsedCreated : nowMs;
      const expiresMs = startedMs + duration * 1000;
      const createdAtIso = saved.createdAt || new Date(startedMs).toISOString();

      const freshAttempt: Test15PracticeTest = {
        ...sourceTest,
        id: saved.id ?? `local-${crypto.randomUUID()}`,
        task_id: task.id,
        student_name: studentProfile.name || '',
        score: null,
        total_questions: null,
        submitted_at: null,
        created_at: createdAtIso,
        expiresAt: new Date(expiresMs).toISOString(),
      };

      setRenderNowMs(nowMs);
      setHistory(prev => [freshAttempt, ...prev]);
      startAttempt(freshAttempt, saved.id ?? null, startedMs, expiresMs);
    } finally {
      setRetaking(false);
    }
  };

  const handleOpenHistoryAttempt = (item: Test15PracticeTest) => {
    const expiryMs = getAttemptExpiryMs(item);
    if (!item.submitted_at && expiryMs !== null && (expiryMs > getNowMs() || readDraft(item.id)?.finishedAt)) {
      const duration = item.durationSeconds || TEST15_DURATION_SECONDS;
      const createdMs = item.created_at ? Date.parse(item.created_at) : NaN;
      const startedMs = Number.isFinite(createdMs) ? createdMs : expiryMs - duration * 1000;
      startAttempt(item, item.id?.startsWith('local-') ? null : item.id ?? null, startedMs, expiryMs);
    } else {
      void handleRetakeAsNewAttempt(item);
    }
  };

  const saveScore = async (submittedAt: string) => {
    if (!task || !activeTest || submittingRef.current) return;
    submittingRef.current = true;

    const mcqQuestions = activeTest.questions.filter(q => q.type === 'mcq');
    const shortQuestions = activeTest.questions.filter(q => q.type === 'short_answer');
    const mcqCorrect = mcqQuestions.filter(q => isMcqCorrect(q, answers[q.id])).length;

    const hasMcq = mcqQuestions.length > 0;
    const gradingMode: 'graded' | 'mixed' | 'self_review' = !hasMcq
      ? 'self_review'
      : shortQuestions.length > 0
      ? 'mixed'
      : 'graded';
    const scoreForRecord = hasMcq ? mcqCorrect : null;
    const totalForRecord = hasMcq ? mcqQuestions.length : shortQuestions.length;
    const pctForRecord = hasMcq ? Math.round((mcqCorrect / mcqQuestions.length) * 100) : null;
    if (activePracticeTestId) {
      setScoreSave('saving');
      const saved = await updateTest15PracticeTestScore(
        activePracticeTestId,
        scoreForRecord,
        hasMcq ? mcqQuestions.length : null,
        studentProfile.name || '',
        submittedAt
      );
      if (!saved.success) {
        setScoreSave('failed');
        submittingRef.current = false;
        return;
      }
      writeDraft(activeTest.id, null);
      setHistory(prev =>
        prev.map(item =>
          item.id === activePracticeTestId
            ? {
                ...item,
                score: scoreForRecord,
                total_questions: hasMcq ? mcqQuestions.length : null,
                submitted_at: submittedAt,
              }
            : item
        )
      );
    }
    // Practice completion never adds Workmap entries or LU.
    addQuizResult({
      taskId: task.id,
      score: scoreForRecord,
      totalQuestions: totalForRecord,
      percentage: pctForRecord,
      completedAt: new Date(submittedAt).toLocaleDateString('vi-VN'),
      gradingMode,
      shortAnswerCount: shortQuestions.length,
    });
    setScoreSave('idle');
    submittingRef.current = false;
  };

  const handleSubmit = () => {
    if (!activeTest || finishedAtRef.current || attemptExpiresAtMs.current === null) return;
    const nowMs = getNowMs();
    const finishedAt = new Date(Math.min(nowMs, attemptExpiresAtMs.current)).toISOString();
    finishedAtRef.current = finishedAt;
    writeDraft(activeTest.id, { answers, finishedAt });
    setElapsed(elapsedMinutes(attemptStartedAtMs.current, attemptExpiresAtMs.current, nowMs));
    setIsSubmitted(true);
    void saveScore(finishedAt);
  };

  const handleAnswerChange = (questionId: string, value: string) => {
    if (finishedAtRef.current) return;
    if (attemptExpiresAtMs.current !== null && getNowMs() >= attemptExpiresAtMs.current) {
      setTimeLeft(0);
      void handleSubmit();
      return;
    }
    const next = { ...answers, [questionId]: value };
    writeDraft(activeTest?.id, { answers: next });
    setAnswers(next);
  };

  const onSyncClock = useEffectEvent(() => {
    if (!activeTest || isSubmitted || attemptExpiresAtMs.current === null) return;
    const remaining = Math.max(0, Math.ceil((attemptExpiresAtMs.current - getNowMs()) / 1000));
    setTimeLeft(remaining);
    if (remaining === 0) {
      void handleSubmit();
    }
  });

  useEffect(() => {
    if (!isOpen || !activeTest || isSubmitted) return;
    onSyncClock();
    const timer = window.setInterval(() => {
      onSyncClock();
    }, 500);
    const onVisibilityOrFocus = () => onSyncClock();
    document.addEventListener('visibilitychange', onVisibilityOrFocus);
    window.addEventListener('focus', onVisibilityOrFocus);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.removeEventListener('focus', onVisibilityOrFocus);
    };
  }, [isOpen, activeTest, isSubmitted]);

  if (!isOpen || !task) return null;

  const isBusy = generating || retaking || scoreSave === 'saving';
  const autoGenWindow = getTest15AutoGenWindow(task.deadline, format(now(), 'yyyy-MM-dd'));
  const questions = activeTest?.questions ?? [];
  const totalQ = questions.length;
  const currentQ = questions[currentIndex];
  const answeredCount = questions.filter(q => (answers[q.id] || '').trim().length > 0).length;
  const mcqQuestions = questions.filter(q => q.type === 'mcq');
  const shortAnswerQuestions = questions.filter(q => q.type === 'short_answer');
  const mcqCorrect = mcqQuestions.filter(q => isMcqCorrect(q, answers[q.id])).length;
  const isTimeUrgent = timeLeft <= 120;
  const isAttemptLocked = isSubmitted || timeLeft <= 0;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={event => {
        event.preventDefault();
        if (!isBusy) onClose();
      }}
      onClick={event => {
        if (event.target === dialogRef.current && !isBusy) {
          onClose();
        }
      }}
      className="fixed inset-0 m-auto w-[min(56rem,calc(100vw-2rem))] max-h-[92vh] p-0 bg-transparent border-0 overflow-visible backdrop:bg-slate-900/70 backdrop:backdrop-blur-md open:flex open:flex-col"
    >
      {/* Modal Main Window */}
      <div className="relative w-full bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="bg-gradient-to-r from-indigo-900 via-blue-900 to-slate-900 text-white p-5 sm:p-6 relative overflow-hidden shrink-0">
          <div className="flex items-start justify-between gap-3 relative z-10">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-12 h-12 rounded-2xl bg-amber-400/20 border border-amber-400/30 text-amber-300 flex items-center justify-center shadow-inner shrink-0">
                <Clock className="w-6 h-6 text-amber-300" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[10px] font-black uppercase tracking-wider bg-amber-400/25 text-amber-200 border border-amber-300/40 px-2.5 py-0.5 rounded-full">
                    {tr('Kiểm tra 15 phút')}
                  </span>
                  <span className="text-[10px] font-black uppercase tracking-wider bg-blue-500/30 text-blue-200 border border-blue-400/30 px-2.5 py-0.5 rounded-full">
                    {tr('Môn')} {tr(task.subject_id)}
                  </span>
                  <span className="text-[10px] font-bold text-slate-300">
                    {tr('Lớp')} {task.class_id}
                  </span>
                </div>
                <h2 id={titleId} className="text-lg sm:text-xl font-black tracking-tight text-white mt-1 truncate">
                  {activeTest ? activeTest.title : tr(task.title)}
                </h2>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              {activeTest && !isSubmitted && (
                <div
                  aria-label={tr('Thời gian còn lại')}
                  className={clsx(
                    'backdrop-blur-sm border px-3 py-1.5 rounded-xl flex items-center gap-2 font-mono font-black text-sm',
                    isTimeUrgent
                      ? 'bg-rose-500/30 border-rose-300/60 text-rose-100'
                      : 'bg-white/10 border-white/20 text-amber-300'
                  )}
                >
                  <Clock className={clsx('w-4 h-4', isTimeUrgent ? 'text-rose-200 animate-pulse' : 'text-amber-300')} />
                  <span>{formatTimer(timeLeft)}</span>
                </div>
              )}

              <button
                type="button"
                onClick={onClose}
                disabled={isBusy}
                aria-label={tr('Đóng')}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-slate-300 hover:text-white flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Body Content */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1 bg-slate-50/50">
          {loadingMeta ? (
            <div className="py-16 text-center space-y-3">
              <Loader2 className="w-8 h-8 text-blue-600 animate-spin mx-auto" />
              <p className="text-xs font-bold text-slate-500">{tr('Đang tải thông tin bài kiểm tra 15 phút...')}</p>
            </div>
          ) : !activeTest ? (
            /* LOBBY / GENERATE PRACTICE TEST SCREEN */
            <div className="space-y-5">
              {missingSchema && (
                <div role="status" className="rounded-2xl bg-amber-50 border border-amber-200 p-4 text-xs font-semibold text-amber-900 flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    {tr('Bảng lưu bài giảng kiểm tra 15 phút chưa được tạo trên cơ sở dữ liệu (cần chạy migration 20261203100000_test15.sql).')}
                  </span>
                </div>
              )}

              {/* Teacher info & Generate CTA */}
              <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="space-y-1.5">
                    <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                      <Sparkles className="w-5 h-5 text-indigo-600" />
                      {tr('Luyện Đề Thi Thử 15 Phút Với AI')}
                    </h3>
                    <p className="text-xs font-semibold text-slate-600 leading-relaxed">
                      {tr('Hệ thống dùng Gemini sinh đề thi thử bám sát bài giảng, format và trọng tâm giáo viên đã giao. Em có thể tạo bao nhiêu đề tùy thích để luyện tập.')}
                    </p>
                    <p className="text-xs font-extrabold text-emerald-700 bg-emerald-50 border border-emerald-200 inline-flex items-center gap-1.5 px-3 py-1 rounded-full">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {tr('Tạo thêm đề thi thử không tốn thêm LU.')}
                    </p>
                  </div>

                  <div className="text-xs font-bold text-slate-600 bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 shrink-0 space-y-1">
                    <div>
                      {tr('Ngày kiểm tra:')} <strong className="text-slate-900">{task.deadline}</strong>
                    </div>
                    <div>
                      {tr('Lịch tự sinh đề ôn (trước 2 ngày):')}{' '}
                      <strong className="text-blue-700">
                        {formatShortDate(autoGenWindow.studyDates[0])}, {formatShortDate(autoGenWindow.studyDates[1])}
                      </strong>
                    </div>
                    <div>
                      {tr('Thời gian làm bài:')} <strong className="text-indigo-700">15 {tr('phút')}</strong>
                    </div>
                  </div>
                </div>

                {autoGenWindow.isInWindow && (
                  <div className="rounded-2xl bg-indigo-50 border border-indigo-200 p-3.5 text-xs font-semibold text-indigo-950 flex flex-wrap items-center justify-between gap-3">
                    <span>
                      <strong>
                        {tr('Đề ôn tự động trước')} {autoGenWindow.daysBefore} {tr('ngày')} (Đề #{autoGenWindow.slotIndex}):
                      </strong>{' '}
                      {tr('Hệ thống đã sẵn sàng sinh đề ôn tập hôm nay bám sát bài giảng và cấu trúc giáo viên cài đặt.')}
                    </span>
                    <button
                      type="button"
                      onClick={handleGenerateTest}
                      disabled={isBusy}
                      className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs cursor-pointer disabled:opacity-60"
                    >
                      {tr('Mở đề ôn hôm nay')}
                    </button>
                  </div>
                )}

                {config && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    {config.desired_format && (
                      <div className="rounded-2xl bg-blue-50/70 border border-blue-200/70 p-3.5 space-y-1">
                        <div className="text-[10px] font-black uppercase tracking-wider text-blue-700">
                          {tr('Format đề mong muốn')}
                        </div>
                        <p className="font-bold text-blue-950 leading-relaxed">{config.desired_format}</p>
                      </div>
                    )}
                    {config.focus_notes && (
                      <div className="rounded-2xl bg-amber-50/70 border border-amber-200/70 p-3.5 space-y-1">
                        <div className="text-[10px] font-black uppercase tracking-wider text-amber-800">
                          {tr('Phần trọng tâm giáo viên nhấn mạnh')}
                        </div>
                        <p className="font-bold text-amber-950 leading-relaxed">{config.focus_notes}</p>
                      </div>
                    )}
                    <div className="sm:col-span-2 rounded-2xl bg-slate-50 border border-slate-200/80 px-3.5 py-2.5 flex items-center gap-2 text-slate-700 font-semibold">
                      <FileText className="w-4 h-4 text-slate-500 shrink-0" />
                      <span>
                        {tr('Tài liệu nguồn:')}{' '}
                        <strong className="text-slate-900">
                          {config.source_filename || tr('Nội dung bài giảng giáo viên đã dán')}
                        </strong>
                      </span>
                    </div>
                  </div>
                )}

                {generateError && (
                  <div role="alert" className="rounded-2xl bg-rose-50 border border-rose-200 p-3.5 text-xs font-bold text-rose-700 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{generateError}</span>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={handleGenerateTest}
                    disabled={isBusy}
                    className="px-6 py-3 rounded-2xl font-black text-xs bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 text-white shadow-lg shadow-indigo-500/25 flex items-center gap-2 transition-all cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2"
                  >
                    {generating ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>{tr('Gemini đang tạo đề thi thử 15 phút...')}</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4" />
                        <span>{tr('Tạo đề thi thử 15 phút')}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Previously generated practice tests for the current student */}
              {history.length > 0 && (
                <div className="bg-white rounded-3xl p-5 border border-slate-200 shadow-xs space-y-3">
                  <h4 className="text-sm font-black text-slate-900 flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-blue-600" />
                    {tr('Các đề thi thử đã tạo')} ({history.length})
                  </h4>

                  <div className="space-y-2">
                    {history.map((item, idx) => {
                      const expiryMs = getAttemptExpiryMs(item);
                      const canResume = !item.submitted_at && expiryMs !== null && expiryMs > renderNowMs;
                      const pendingSave = !item.submitted_at && item.id && !item.id.startsWith('local-') && readDraft(item.id)?.finishedAt;
                      const hasShort = item.questions.some(q => q.type === 'short_answer');
                      return (
                        <div
                          key={item.id || idx}
                          className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="font-extrabold text-xs text-slate-900 truncate">{item.title}</div>
                            <div className="text-[11px] font-semibold text-slate-500 flex flex-wrap items-center gap-2 mt-0.5">
                              <span>{item.questions.length} {tr('câu')}</span>
                              {item.score !== null && item.score !== undefined && item.total_questions ? (
                                <span className="text-emerald-700 font-extrabold">
                                  • {hasShort ? tr('Điểm trắc nghiệm:') : tr('Điểm gần nhất:')} {item.score}/{item.total_questions}
                                </span>
                              ) : item.submitted_at ? (
                                <span className="text-indigo-700 font-extrabold">
                                  • {tr('Đã nộp · Tự đối chiếu đáp án')}
                                </span>
                              ) : pendingSave ? (
                                <span className="text-rose-700 font-extrabold">• {tr('Chưa lưu kết quả')}</span>
                              ) : canResume ? (
                                <span className="text-amber-700 font-extrabold">
                                  • {tr('Đang làm dở')}
                                </span>
                              ) : (
                                <span className="text-slate-500 font-bold">
                                  • {tr('Hết giờ lượt cũ')}
                                </span>
                              )}
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleOpenHistoryAttempt(item)}
                            className="px-4 py-2 rounded-xl bg-white hover:bg-indigo-50 border border-indigo-200 text-indigo-700 font-extrabold text-xs flex items-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                          >
                            {pendingSave ? tr('Thử lưu kết quả lại') : canResume ? (
                              <>
                                <Play className="w-3.5 h-3.5 fill-indigo-700" />
                                {tr('Tiếp tục làm')}
                              </>
                            ) : (
                              <>
                                <RotateCcw className="w-3.5 h-3.5" />
                                {tr('Làm lại (lượt mới)')}
                              </>
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          ) : isSubmitted ? (
            /* RESULTS & EXPLANATIONS SCREEN */
            <div className="space-y-6 animate-in fade-in duration-300">
              <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm text-center space-y-4">
                <div className="w-16 h-16 bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 rounded-3xl flex items-center justify-center mx-auto shadow-inner">
                  <Award className="w-8 h-8 text-emerald-600" />
                </div>

                <div>
                  <span className="text-xs font-black uppercase text-slate-400 tracking-wider">
                    {tr('Kết Quả Đề Thi Thử 15 Phút')}
                  </span>
                  {mcqQuestions.length > 0 ? (
                    <h3 className="text-2xl sm:text-3xl font-black text-slate-900 mt-1">
                      {fill(
                        shortAnswerQuestions.length > 0
                          ? 'Trắc nghiệm: {correct}/{total} câu đúng ({percent}%)'
                          : '{correct}/{total} câu đúng ({percent}%)',
                        {
                          correct: mcqCorrect,
                          total: mcqQuestions.length,
                          percent: Math.round((mcqCorrect / mcqQuestions.length) * 100),
                        },
                        lang
                      )}
                    </h3>
                  ) : (
                    <h3 className="text-2xl font-black text-slate-900 mt-1">
                      {tr('Đã Hoàn Thành Đề Tự Luận Ngắn')}
                    </h3>
                  )}
                  {shortAnswerQuestions.length > 0 && (
                    <p className="text-xs font-bold text-indigo-700 mt-1">
                      {fill('Gồm {count} câu tự luận ngắn — hãy đối chiếu đáp án mẫu và giải thích bên dưới.', {
                        count: shortAnswerQuestions.length,
                      }, lang)}
                    </p>
                  )}
                </div>

                {scoreSave === 'saving' && <p role="status" className="text-xs font-bold text-slate-600">{tr('Đang lưu kết quả...')}</p>}
                {scoreSave === 'failed' && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-bold text-rose-700">
                    <p role="alert">{tr('Chưa lưu được kết quả. Em có thể thử lại.')}</p>
                    <button type="button" className="mt-2 rounded-lg border border-rose-300 bg-white px-3 py-1.5"
                      onClick={() => { if (finishedAtRef.current) void saveScore(finishedAtRef.current); }}>
                      {tr('Thử lưu kết quả lại')}
                    </button>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={handleGenerateTest}
                    disabled={isBusy}
                    className="px-5 py-2.5 rounded-xl font-black text-xs bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 text-white shadow-md flex items-center gap-1.5 cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                  >
                    {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                    {generating ? tr('Gemini đang tạo đề thi thử 15 phút...') : tr('Tạo đề thi thử mới (0 LU)')}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleRetakeAsNewAttempt(activeTest)}
                    disabled={isBusy}
                    className="px-4 py-2.5 rounded-xl font-extrabold text-xs bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 flex items-center gap-1.5 cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500"
                  >
                    {retaking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
                    {tr('Làm lại (lượt mới)')}
                  </button>
                </div>

                {generateError && (
                  <div role="alert" className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs font-bold text-rose-700 text-left flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{generateError}</span>
                  </div>
                )}
              </div>

              {activeTest.missingTopics.length > 0 && (
                <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 text-xs font-semibold text-amber-900 space-y-1">
                  <div className="font-black text-amber-950">
                    {tr('Chủ đề nhấn mạnh chưa có trong tài liệu bài giảng:')}
                  </div>
                  <p>{activeTest.missingTopics.join(', ')}</p>
                </div>
              )}

              <TimeReportForm key={`${task.id}-${activePracticeTestId || 'local'}`} task={task} elapsed={elapsed} />

              {/* Detailed Review */}
              <div className="space-y-4">
                <h4 className="font-black text-slate-900 text-sm flex items-center gap-2">
                  <HelpCircle className="w-4 h-4 text-blue-600" />
                  {tr('Chi Tiết Đáp Án & Hướng Dẫn Giải:')}
                </h4>

                {questions.map((q, idx) => {
                  const chosen = answers[q.id];
                  const isMcq = q.type === 'mcq';
                  const correct = isMcq ? isMcqCorrect(q, chosen) : null;

                  return (
                    <div
                      key={q.id}
                      className={clsx(
                        'bg-white rounded-2xl p-5 border shadow-2xs space-y-3',
                        correct === true
                          ? 'border-emerald-200 bg-emerald-50/20'
                          : correct === false
                          ? 'border-rose-200 bg-rose-50/20'
                          : 'border-indigo-200 bg-indigo-50/20'
                      )}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5">
                          <span
                            className={clsx(
                              'w-6 h-6 rounded-lg text-white font-extrabold text-xs flex items-center justify-center shrink-0 mt-0.5',
                              correct === true
                                ? 'bg-emerald-600'
                                : correct === false
                                ? 'bg-rose-600'
                                : 'bg-indigo-600'
                            )}
                          >
                            {idx + 1}
                          </span>
                          <div className="space-y-1">
                            <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                              {q.topic}
                            </div>
                            <div className="font-extrabold text-slate-900 text-sm leading-relaxed">
                              {q.question}
                            </div>
                          </div>
                        </div>

                        <span
                          className={clsx(
                            'text-xs font-black px-2.5 py-0.5 rounded-md shrink-0 border',
                            correct === true
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : correct === false
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : 'bg-indigo-50 text-indigo-700 border-indigo-200'
                          )}
                        >
                          {correct === true
                            ? tr('✓ Đúng')
                            : correct === false
                            ? tr('✗ Sai')
                            : tr('Tự luận ngắn')}
                        </span>
                      </div>

                      <div className="space-y-1.5 pl-8 text-xs font-semibold">
                        <div className="text-slate-700">
                          {tr('Câu trả lời của em:')}{' '}
                          <strong
                            className={
                              correct === true
                                ? 'text-emerald-700'
                                : correct === false
                                ? 'text-rose-700'
                                : 'text-slate-900'
                            }
                          >
                            {chosen?.trim() || tr('(Chưa trả lời)')}
                          </strong>
                        </div>

                        {correct !== true && (
                          <div className="text-emerald-700 font-extrabold">
                            {isMcq ? tr('Đáp án chính xác:') : tr('Đáp án mẫu / Tiêu chí chấm:')} {q.correctAnswer}
                          </div>
                        )}

                        {q.explanation && (
                          <div className="p-3 rounded-xl bg-blue-50/80 border border-blue-200 text-blue-900 text-[11px] font-semibold mt-2 leading-relaxed">
                            <strong>{tr('Giải thích chi tiết:')}</strong> {q.explanation}
                          </div>
                        )}

                        {q.source && (
                          <div className="text-[11px] font-semibold text-slate-500">
                            {tr('Nguồn bài giảng:')} {q.source}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            /* ACTIVE TEST PLAYER SCREEN */
            <div className="space-y-5">
              {activeTest.missingTopics.length > 0 && (
                <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3 text-xs font-semibold text-amber-900">
                  <strong>{tr('Chủ đề nhấn mạnh chưa có trong tài liệu bài giảng:')}</strong>{' '}
                  {activeTest.missingTopics.join(', ')}
                </div>
              )}

              {/* Question Navigator Bar */}
              <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-2xs space-y-2.5">
                <div className="flex items-center justify-between text-xs font-extrabold text-slate-500">
                  <span>
                    {tr('Danh Sách Câu Hỏi (')}
                    {totalQ} {tr('câu):')}
                  </span>
                  <span>
                    {tr('Đã trả lời:')} {answeredCount}/{totalQ}
                  </span>
                </div>

                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  {questions.map((q, idx) => {
                    const isAnswered = (answers[q.id] || '').trim().length > 0;
                    const isCurrent = idx === currentIndex;
                    return (
                      <button
                        key={q.id}
                        type="button"
                        aria-label={`${tr('Câu')} ${idx + 1}`}
                        aria-current={isCurrent ? 'step' : undefined}
                        onClick={() => setCurrentIndex(idx)}
                        className={clsx(
                          'w-9 h-9 rounded-xl font-extrabold text-xs flex items-center justify-center transition-all cursor-pointer border shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500',
                          isCurrent
                            ? 'bg-blue-600 text-white border-blue-600 shadow-md shadow-blue-500/20 scale-105'
                            : isAnswered
                            ? 'bg-blue-50 text-blue-700 border-blue-200'
                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                        )}
                      >
                        {idx + 1}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Active Question Card */}
              {currentQ && (
                <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-5">
                  <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[10px] font-black uppercase tracking-wider text-blue-600 bg-blue-50 border border-blue-200 px-2.5 py-0.5 rounded-full">
                          {tr('Câu')} {currentIndex + 1} / {totalQ}
                        </span>
                        <span className="text-[10px] font-extrabold text-slate-600 bg-slate-100 px-2.5 py-0.5 rounded-full">
                          {currentQ.topic}
                        </span>
                        <span className="text-[10px] font-bold text-slate-500">
                          ~{currentQ.estimatedSeconds}s
                        </span>
                      </div>
                      <h3 className="text-base font-black text-slate-900 leading-relaxed">
                        {currentQ.question}
                      </h3>
                    </div>
                  </div>

                  {currentQ.type === 'mcq' ? (
                    <fieldset disabled={isAttemptLocked} className="space-y-3 disabled:opacity-60">
                      <legend className="sr-only">{tr('Chọn một đáp án')}</legend>
                      {currentQ.options.map((opt, oIdx) => {
                        const isSelected = answers[currentQ.id] === opt;
                        const optionId = `${currentQ.id}-opt-${oIdx}`;
                        return (
                          <label
                            key={optionId}
                            htmlFor={optionId}
                            className={clsx(
                              'p-4 rounded-2xl border transition-all flex items-center justify-between gap-3 text-xs sm:text-sm font-extrabold focus-within:ring-2 focus-within:ring-blue-500',
                              isAttemptLocked ? 'cursor-not-allowed' : 'cursor-pointer',
                              isSelected
                                ? 'bg-blue-50/90 border-blue-500 text-blue-950 shadow-sm'
                                : 'bg-slate-50 hover:bg-slate-100/80 border-slate-200 text-slate-800'
                            )}
                          >
                            <input
                              id={optionId}
                              type="radio"
                              name={`test15-q-${currentQ.id}`}
                              value={opt}
                              checked={isSelected}
                              disabled={isAttemptLocked}
                              onChange={() => handleAnswerChange(currentQ.id, opt)}
                              className="sr-only"
                            />
                            <span className="leading-relaxed">{opt}</span>
                            <span
                              aria-hidden="true"
                              className={clsx(
                                'w-5 h-5 rounded-full border flex items-center justify-center shrink-0',
                                isSelected ? 'bg-blue-600 border-blue-600 text-white' : 'border-slate-300'
                              )}
                            >
                              {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                            </span>
                          </label>
                        );
                      })}
                    </fieldset>
                  ) : (
                    <div className="space-y-2">
                      <label htmlFor={shortAnswerId} className="block text-xs font-extrabold text-slate-700">
                        {tr('Nhập câu trả lời ngắn của em')}
                      </label>
                      <textarea
                        id={shortAnswerId}
                        rows={4}
                        value={answers[currentQ.id] || ''}
                        disabled={isAttemptLocked}
                        onChange={e => handleAnswerChange(currentQ.id, e.target.value)}
                        placeholder={tr('Viết câu trả lời ngắn gọn, bám sát kiến thức bài học...')}
                        className="w-full bg-slate-50 border border-slate-200 rounded-2xl p-3.5 text-sm font-semibold text-slate-900 focus:ring-2 focus:ring-blue-500 focus:outline-none placeholder:text-slate-400 disabled:opacity-60 disabled:cursor-not-allowed"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Controls */}
        <div className="p-4 sm:p-5 bg-white border-t border-slate-200 flex items-center justify-between gap-2 shrink-0">
          {!activeTest ? (
            <button
              type="button"
              onClick={onClose}
              disabled={isBusy}
              className="ml-auto px-6 py-2.5 rounded-xl font-extrabold text-xs bg-slate-900 hover:bg-slate-800 text-white shadow-md transition-all cursor-pointer disabled:opacity-50"
            >
              {tr('Đóng')}
            </button>
          ) : isSubmitted ? (
            <>
              <button
                type="button"
                onClick={() => setActiveTest(null)}
                disabled={isBusy}
                className="px-4 py-2.5 rounded-xl font-bold text-xs text-slate-700 hover:bg-slate-100 border border-slate-200 flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                {tr('Danh sách đề thi thử')}
              </button>
              <button
                type="button"
                onClick={onClose}
                disabled={isBusy}
                className="px-6 py-2.5 rounded-xl font-extrabold text-xs bg-slate-900 hover:bg-slate-800 text-white shadow-md transition-all cursor-pointer"
              >
                {tr('Hoàn Tất & Quay Lại Workmap')}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setCurrentIndex(prev => Math.max(0, prev - 1))}
                disabled={currentIndex === 0}
                className="px-4 py-2.5 rounded-xl font-bold text-xs text-slate-600 hover:bg-slate-100 disabled:opacity-40 transition-colors border border-slate-200 flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" /> {tr('Câu Trước')}
              </button>

              <div className="flex items-center gap-2">
                {currentIndex < totalQ - 1 && (
                  <button
                    type="button"
                    onClick={() => setCurrentIndex(prev => Math.min(totalQ - 1, prev + 1))}
                    className="px-5 py-2.5 rounded-xl font-extrabold text-xs bg-blue-600 hover:bg-blue-700 text-white shadow-sm flex items-center gap-1.5 transition-all cursor-pointer"
                  >
                    {tr('Câu Tiếp')} <ArrowRight className="w-4 h-4" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void handleSubmit()}
                  className="px-5 py-2.5 rounded-xl font-extrabold text-xs bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white shadow-md shadow-emerald-500/20 flex items-center gap-1.5 transition-all cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" /> {tr('Nộp Bài')}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </dialog>
  );
};
