'use client';

import { useTranslate } from '@/lib/i18n';
import { LanguageToggle } from '@/components/LanguageToggle';
import { useState, useEffect } from 'react';
import { 
  Settings2, Database, Save, Printer, Upload, BookOpen, LogOut, Sparkles, ShieldCheck
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import clsx from 'clsx';
import QuestionBank from '@/components/teacher/QuestionBank';
import { AssignmentForm } from '@/components/teacher/AssignmentForm';
import { AssignmentManager } from '@/components/teacher/AssignmentManager';
import { ClassCalibrationPanel } from '@/components/teacher/ClassCalibrationPanel';
import { TeacherTestGeneratorModal } from '@/components/teacher/TeacherTestGeneratorModal';
import { CalibrationWarning } from '@/components/WorkloadFigures';
import { useStore } from '@/store/useStore';
import { fetchQuestionPackages } from '@/lib/api';
import { canTeacherManageSubject } from '@/lib/teacher-permissions';
import { supabase } from '@/lib/supabase';

type SidebarTab = 'setup' | 'question-bank' | 'saved-tests';

export default function Dashboard() {
  const tr = useTranslate();
  const [activeTab, setActiveTab] = useState<SidebarTab>('setup');
  const [pkgCount, setPkgCount] = useState<number | null>(null);
  const [showQuickGenerator, setShowQuickGenerator] = useState(false);
  const router = useRouter();
  const { loadData, refreshCalibration, teacherProfile, subjects, classes } = useStore();

  useEffect(() => {
    void loadData();
  }, [loadData, activeTab]);

  useEffect(() => {
    let active = true;
    fetchQuestionPackages().then(pkgs => {
      if (!active) return;
      const visible = teacherProfile
        ? pkgs.filter(p => canTeacherManageSubject(teacherProfile, p.subject))
        : pkgs;
      setPkgCount(visible.length);
    }).catch(() => {});
    return () => {
      active = false;
    };
  }, [activeTab, teacherProfile]);

  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') void refreshCalibration(); };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    const timer = window.setInterval(refresh, 30000);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
      window.clearInterval(timer);
    };
  }, [refreshCalibration]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans flex flex-col">
      {/* Top Header */}
      <header className="border-b border-slate-200 bg-white px-6 py-4 flex items-center justify-between sticky top-0 z-10 shadow-sm">
        <div className="flex items-center gap-3 sm:gap-4">
          <div className="w-10 h-10 bg-blue-600 rounded-xl flex items-center justify-center text-white shadow-md shadow-blue-500/20 shrink-0">
            <BookOpen className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-bold text-base sm:text-lg text-slate-900 tracking-tight leading-tight">{tr("Hệ Thống Lập Kế Hoạch & Thiết Kế Đề Thi")}</h1>
            <p className="text-[10px] sm:text-xs text-slate-500 font-medium mt-0.5 leading-snug hidden sm:block">{tr("Chuyên môn hóa cho Giáo viên • Quản lý cấu trúc thời gian và câu hỏi thông minh")}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 sm:gap-4 shrink-0">
          {teacherProfile && (
            <div className="hidden md:flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs">
              <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0" />
              <div className="leading-tight">
                <div className="font-extrabold text-slate-900">{teacherProfile.name}</div>
                <div className="text-[10px] font-semibold text-slate-500">
                  {teacherProfile.isFullAccess
                    ? tr('Toàn quyền điều phối')
                    : `${tr('Môn')}: ${teacherProfile.subjects.join(', ') || '—'} · ${tr('Lớp')}: ${teacherProfile.classes.join(', ') || '—'}`}
                </div>
              </div>
            </div>
          )}
          <LanguageToggle />
          <button 
            onClick={async () => {
              await supabase.auth.signOut().catch(() => {});
              router.push('/login');
            }}
            className="flex items-center gap-1 sm:gap-2 text-xs sm:text-sm text-slate-500 hover:text-rose-600 font-medium px-2 sm:px-3 py-2 rounded-xl hover:bg-rose-50 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span className="hidden sm:inline">{tr("Đăng xuất")}</span>
          </button>
        </div>
      </header>

      <div className="flex flex-col lg:flex-row flex-1 p-4 sm:p-6 gap-6 max-w-7xl mx-auto w-full">
        {/* Sidebar */}
        <aside className="w-full lg:w-64 shrink-0 flex flex-col gap-6 sm:gap-8">
          <div>
            <h3 className="text-[11px] sm:text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3 sm:mb-4 px-2">{tr("CÁC BƯỚC THỰC HIỆN")}</h3>
            <nav className="space-y-1.5 sm:space-y-1 flex flex-col sm:block">
              <button 
                onClick={() => setActiveTab('setup')}
                className={clsx("w-full flex items-center gap-3 px-4 py-3 rounded-xl font-medium transition-colors text-left", 
                  activeTab === 'setup' ? "bg-blue-600 text-white shadow-md shadow-blue-500/20" : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                )}>
                <Settings2 className="w-5 h-5" />
                {tr("1. Thiết lập & Sinh đề")}
              </button>
              
              <button 
                onClick={() => setActiveTab('question-bank')}
                className={clsx("w-full flex items-center gap-3 px-4 py-3 rounded-xl font-medium transition-colors text-left", 
                  activeTab === 'question-bank' ? "bg-blue-600 text-white shadow-md shadow-blue-500/20" : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                )}>
                <Database className="w-5 h-5" />
                {tr("2. Ngân hàng câu hỏi")}
                <span className={clsx("ml-auto text-xs py-0.5 px-2.5 rounded-full font-bold", 
                  activeTab === 'question-bank' ? "bg-blue-700 text-white" : "bg-blue-100 text-blue-600"
                )}>
                  {pkgCount !== null ? `${pkgCount} ${tr("Gói")}` : tr("Gói")}
                </span>
              </button>
              
              <button 
                onClick={() => setActiveTab('saved-tests')}
                className={clsx("w-full flex items-center gap-3 px-4 py-3 rounded-xl font-medium transition-colors text-left", 
                  activeTab === 'saved-tests' ? "bg-blue-600 text-white shadow-md shadow-blue-500/20" : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                )}>
                <Save className="w-5 h-5" />
                {tr("3. Quản lý bài tập & Đề thi")}
              </button>
            </nav>
          </div>

          <div>
            <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-4 px-2">{tr("TẠO & XUẤT ĐỀ KIỂM TRA")}</h3>
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setShowQuickGenerator(true)}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 text-white rounded-xl text-sm font-bold shadow-md shadow-indigo-500/30 transition-all cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                {tr("Tạo đề kiểm tra (AI)")}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-white hover:bg-slate-50 text-slate-700 rounded-xl text-sm font-medium border border-slate-200 shadow-sm transition-colors cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                {tr("In đề thi & Lời giải (PDF)")}
              </button>
            </div>
          </div>

          <div>
            <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-4 px-2">{tr("NHẬP ĐỀ THI CÓ SẴN")}</h3>
            <button
              type="button"
              onClick={() => setActiveTab('question-bank')}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-slate-50 hover:bg-slate-100 border border-dashed border-slate-300 hover:border-slate-400 text-slate-600 rounded-xl text-sm font-medium transition-colors cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              {tr("Mở Ngân hàng câu hỏi")}
            </button>
          </div>
        </aside>

        {/* Main Content */}
        <main className="flex-1 min-w-0">
          <CalibrationWarning />
          <ClassCalibrationPanel />
          
          {activeTab === 'setup' && (
            <div className="mt-2">
              <AssignmentForm onNavigateToQuestionBank={() => setActiveTab('question-bank')} />
            </div>
          )}

          {activeTab === 'question-bank' && <QuestionBank />}
          
          {activeTab === 'saved-tests' && <AssignmentManager />}
          

        </main>
      </div>

      <TeacherTestGeneratorModal
        isOpen={showQuickGenerator}
        onClose={() => setShowQuickGenerator(false)}
        subjectId={subjects?.[0] || 'Toán'}
        classId={classes?.[0] || '12/22'}
        title={`${tr('Đề kiểm tra thử 15 phút')} — ${tr(subjects?.[0] || 'Toán')}`}
        testDate="2026-12-06"
      />
    </div>
  );
}
