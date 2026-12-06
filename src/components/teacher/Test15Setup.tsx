'use client';

import React, { useId, useRef, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Clock,
  FileText,
  Loader2,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import clsx from 'clsx';
import { useLanguage, useTranslate } from '@/lib/i18n';
import { WorkloadFigures } from '@/components/WorkloadFigures';
import { TEST15_THEORY_MINUTES } from '@/lib/engine/calculator';
import { getSubjectKey } from '@/lib/engine/subject-group';
import { test15StudyDates, type Workload } from '@/lib/engine/workload';
import {
  MATH_TEST15_DEFAULT_FORMAT,
  MATH_TEST15_FOCUS_NOTES,
  MATH_WORKMAP_TRAINING_MATERIAL,
  formatShortDate,
} from '@/lib/test15-presets';
import { TeacherTestGeneratorModal } from './TeacherTestGeneratorModal';
import {
  TEST15_MAX_PDF_BYTES,
  TEST15_MAX_TEXT_BYTES,
  hasNullBytes,
  hasPdfEncryptMarker,
  isPdfSignature,
  type Test15SourceType,
} from '@/lib/test15';

export interface Test15DraftValue {
  sourceType: Test15SourceType;
  sourceFilename: string | null;
  sourceText: string;
  sourcePdfBase64: string | null;
  uploadedFile: File | null;
  desiredFormat: string;
  focusNotes: string;
}

export const INITIAL_TEST15_DRAFT: Test15DraftValue = {
  sourceType: 'text',
  sourceFilename: null,
  sourceText: '',
  sourcePdfBase64: null,
  uploadedFile: null,
  desiredFormat: '',
  focusNotes: '',
};

interface Test15SetupProps {
  subjectId: string;
  classId?: string;
  title: string;
  testDate: string;
  value: Test15DraftValue;
  onChange: (next: Test15DraftValue) => void;
  load: ReturnType<Workload['measure']>;
  validationError?: string | null;
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  const parts: string[] = [];
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    let chunkStr = '';
    const end = Math.min(i + chunkSize, bytes.length);
    for (let j = i; j < end; j++) {
      chunkStr += String.fromCharCode(bytes[j]);
    }
    parts.push(chunkStr);
  }
  return btoa(parts.join(''));
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const Test15Setup: React.FC<Test15SetupProps> = ({
  subjectId,
  classId = '12/22',
  title,
  testDate,
  value,
  onChange,
  load,
  validationError,
}) => {
  const tr = useTranslate();
  const lang = useLanguage(s => s.lang);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const sourceTextId = useId();
  const fileInputId = useId();
  const formatId = useId();
  const focusId = useId();

  const [inputMode, setInputMode] = useState<'paste' | 'upload'>(
    value.sourceType === 'text' ? 'paste' : 'upload'
  );
  const [fileError, setFileError] = useState<string | null>(null);
  const [fileSize, setFileSize] = useState<number | null>(value.uploadedFile?.size ?? null);
  const [suggesting, setSuggesting] = useState(false);
  const [suggestError, setSuggestError] = useState<string | null>(null);
  const [suggestRationale, setSuggestRationale] = useState<string | null>(null);
  const [showTeacherGenerator, setShowTeacherGenerator] = useState(false);

  const [studyDay1, studyDay2] = test15StudyDates(testDate);
  const isMath = getSubjectKey(subjectId) === 'toan';
  const textByteCount = new TextEncoder().encode(value.sourceText).byteLength;
  const textTooLarge = textByteCount > TEST15_MAX_TEXT_BYTES;

  const handleModeSwitch = (mode: 'paste' | 'upload') => {
    setInputMode(mode);
    setFileError(null);
    if (mode === 'paste') {
      onChange({
        ...value,
        sourceType: 'text',
        sourceFilename: null,
        sourcePdfBase64: null,
        uploadedFile: null,
      });
      setFileSize(null);
    } else if (value.sourceType === 'text') {
      onChange({
        ...value,
        sourceType: value.sourcePdfBase64 ? 'pdf' : 'txt',
      });
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setFileError(null);

    if (file.size === 0) {
      setFileError(tr('File bài giảng đang trống, vui lòng chọn file khác.'));
      return;
    }

    if (file.size > TEST15_MAX_PDF_BYTES) {
      setFileError(tr('File vượt quá dung lượng tối đa 4 MB. Vui lòng nén hoặc rút gọn bài giảng.'));
      return;
    }

    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      const lowerName = file.name.toLowerCase();
      const mime = (file.type || '').toLowerCase();

      const looksLikePdf = isPdfSignature(bytes) || mime === 'application/pdf' || lowerName.endsWith('.pdf');
      const looksLikeTxt = mime.startsWith('text/') || lowerName.endsWith('.txt');

      if (looksLikePdf) {
        if (!isPdfSignature(bytes)) {
          setFileError(tr('File không đúng định dạng PDF hợp lệ (thiếu chữ ký %PDF-).'));
          return;
        }
        if (hasPdfEncryptMarker(bytes)) {
          setFileError(tr('File PDF đang được mã hóa hoặc đặt mật khẩu. Vui lòng tải lên bản PDF không khóa.'));
          return;
        }
        const base64 = uint8ArrayToBase64(bytes);
        setFileSize(file.size);
        onChange({
          ...value,
          sourceType: 'pdf',
          sourceFilename: file.name,
          sourceText: '',
          sourcePdfBase64: base64,
          uploadedFile: file,
        });
        return;
      }

      if (looksLikeTxt) {
        if (bytes.byteLength > TEST15_MAX_TEXT_BYTES) {
          setFileError(tr('Nội dung văn bản vượt quá giới hạn 200 KB. Vui lòng rút gọn bài giảng.'));
          return;
        }
        if (hasNullBytes(bytes)) {
          setFileError(tr('File TXT chứa dữ liệu nhị phân không hợp lệ. Chỉ hỗ trợ file văn bản UTF-8.'));
          return;
        }
        let decoded = '';
        try {
          decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes).trim();
        } catch {
          setFileError(tr('Không thể đọc file TXT bằng bảng mã UTF-8. Vui lòng lưu lại file dưới dạng UTF-8.'));
          return;
        }
        if (!decoded) {
          setFileError(tr('File TXT không có nội dung văn bản.'));
          return;
        }
        setFileSize(file.size);
        onChange({
          ...value,
          sourceType: 'txt',
          sourceFilename: file.name,
          sourceText: decoded,
          sourcePdfBase64: null,
          uploadedFile: file,
        });
        return;
      }

      setFileError(tr('Định dạng file không được hỗ trợ. Chỉ chấp nhận file PDF hoặc TXT (UTF-8).'));
    } catch {
      setFileError(tr('Không thể đọc file vừa chọn. Vui lòng thử lại.'));
    }
  };

  const handleRemoveFile = () => {
    setFileError(null);
    setFileSize(null);
    onChange({
      ...value,
      sourceType: 'txt',
      sourceFilename: null,
      sourceText: '',
      sourcePdfBase64: null,
      uploadedFile: null,
    });
  };

  const handleSuggestFormat = async () => {
    setSuggestError(null);
    setSuggestRationale(null);
    setSuggesting(true);

    try {
      const formData = new FormData();
      formData.append('subject', subjectId);
      formData.append('title', title);
      formData.append('focusNotes', value.focusNotes);
      formData.append('lang', lang);

      if (inputMode === 'upload' && value.uploadedFile) {
        formData.append('file', value.uploadedFile);
      } else if (value.sourceText.trim()) {
        formData.append('sourceText', value.sourceText.trim());
      }

      const res = await fetch('/api/test15/suggest-format', {
        method: 'POST',
        headers: { 'x-lang': lang },
        body: formData,
      });
      const data = (await res.json().catch(() => ({}))) as {
        suggestedFormat?: string;
        rationale?: string;
        error?: string;
      };

      if (!res.ok || !data.suggestedFormat) {
        setSuggestError(data.error || tr('Không thể nhận gợi ý format từ AI. Vui lòng thử lại.'));
        return;
      }

      onChange({ ...value, desiredFormat: data.suggestedFormat });
      if (data.rationale) setSuggestRationale(data.rationale);
    } catch {
      setSuggestError(tr('Không thể kết nối dịch vụ AI lúc này. Vui lòng thử lại.'));
    } finally {
      setSuggesting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Fixed 15-minute Workload & Schedule Summary */}
      <div className="rounded-2xl bg-blue-50/80 border border-blue-200/80 p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-blue-950 font-black text-sm">
            <Clock className="w-4 h-4 text-blue-600 shrink-0" />
            <span>{tr('Định mức Kiểm tra 15 phút')}</span>
          </div>
          <span className="text-[11px] font-extrabold px-2.5 py-0.5 rounded-lg bg-white border border-blue-200 text-blue-800">
            {tr('CDC lý thuyết')}: 5.0
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs font-semibold text-blue-900">
          <span>
            {TEST15_THEORY_MINUTES * 2} {tr('phút')} (2 × 15p = 1.0 LU) · <WorkloadFigures load={load} />
          </span>
          <span className="inline-flex items-center gap-1 font-extrabold text-indigo-800">
            <Calendar className="w-3.5 h-3.5 text-indigo-600" />
            {tr('Tự sinh đề ôn trước 2 ngày:')} {formatShortDate(studyDay1)}, {formatShortDate(studyDay2)} ({tr('trước ngày kiểm tra')} {formatShortDate(testDate)})
          </span>
        </div>

        <p className="text-[11px] font-semibold text-blue-800/90 leading-relaxed">
          {tr('Với bài kiểm tra 15 phút (Cổng 4), hệ thống tự động đặt lịch ôn trước 2 ngày trên Workmap và mỗi ngày sinh 1 đề ôn thử theo đúng cấu trúc giáo viên nhập. Học sinh có thể luyện thêm mà không tốn thêm LU.')}
        </p>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => setShowTeacherGenerator(true)}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-extrabold text-xs shadow-sm flex items-center gap-1.5 transition-all cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {tr('Tạo đề kiểm tra với AI (Xem trước & In)')}
          </button>

          {isMath && (
            <button
              type="button"
              onClick={() => {
                setInputMode('paste');
                onChange({
                  ...value,
                  sourceType: 'text',
                  sourceFilename: null,
                  sourcePdfBase64: null,
                  uploadedFile: null,
                  sourceText: MATH_WORKMAP_TRAINING_MATERIAL,
                  desiredFormat: MATH_TEST15_DEFAULT_FORMAT,
                  focusNotes: MATH_TEST15_FOCUS_NOTES,
                });
              }}
              className="px-3.5 py-2 rounded-xl bg-white hover:bg-indigo-50 text-indigo-800 border border-indigo-200 font-extrabold text-xs flex items-center gap-1.5 transition-all cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              {tr('Nạp 4 đề Toán Workmap (10 TN + 2 TL)')}
            </button>
          )}
        </div>
      </div>

      <TeacherTestGeneratorModal
        isOpen={showTeacherGenerator}
        onClose={() => setShowTeacherGenerator(false)}
        subjectId={subjectId}
        classId={classId}
        title={title}
        testDate={testDate}
        initialFormat={value.desiredFormat}
        initialFocusNotes={value.focusNotes}
        initialSourceText={value.sourceText}
        uploadedFile={value.uploadedFile}
      />

      {/* Lecture Material Input (Paste OR Upload PDF/TXT) */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <span className="text-xs font-extrabold text-slate-700 uppercase tracking-wider">
            {tr('Nội dung bài giảng nguồn')} <span className="text-rose-600">*</span>
          </span>

          <div
            role="group"
            aria-label={tr('Chọn cách cung cấp nội dung bài giảng')}
            className="inline-flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200"
          >
            <button
              type="button"
              aria-pressed={inputMode === 'paste'}
              onClick={() => handleModeSwitch('paste')}
              className={clsx(
                'px-3 py-1.5 rounded-lg text-xs font-extrabold transition-all cursor-pointer flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500',
                inputMode === 'paste'
                  ? 'bg-white text-blue-700 shadow-xs border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              )}
            >
              <FileText className="w-3.5 h-3.5" />
              {tr('Dán nội dung bài giảng')}
            </button>
            <button
              type="button"
              aria-pressed={inputMode === 'upload'}
              onClick={() => handleModeSwitch('upload')}
              className={clsx(
                'px-3 py-1.5 rounded-lg text-xs font-extrabold transition-all cursor-pointer flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500',
                inputMode === 'upload'
                  ? 'bg-white text-blue-700 shadow-xs border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              )}
            >
              <Upload className="w-3.5 h-3.5" />
              {tr('Tải file PDF / TXT')}
            </button>
          </div>
        </div>

        {inputMode === 'paste' ? (
          <div className="space-y-1.5">
            <label htmlFor={sourceTextId} className="sr-only">
              {tr('Dán nội dung bài giảng')}
            </label>
            <textarea
              id={sourceTextId}
              rows={6}
              value={value.sourceText}
              onChange={e =>
                onChange({
                  ...value,
                  sourceType: 'text',
                  sourceFilename: null,
                  sourcePdfBase64: null,
                  uploadedFile: null,
                  sourceText: e.target.value,
                })
              }
              placeholder={tr('Dán tóm tắt lý thuyết, định nghĩa, công thức hoặc nội dung bài giảng vào đây...')}
              className={clsx(
                'w-full bg-slate-50 border rounded-2xl p-3.5 text-xs font-semibold text-slate-800 focus:ring-2 focus:ring-blue-500 focus:outline-none placeholder:text-slate-400',
                textTooLarge ? 'border-rose-400 bg-rose-50/40' : 'border-slate-200'
              )}
            />
            <div className="flex items-center justify-between text-[11px] font-semibold">
              <span className={textTooLarge ? 'text-rose-600 font-bold' : 'text-slate-500'}>
                {formatBytes(textByteCount)} / {formatBytes(TEST15_MAX_TEXT_BYTES)}
              </span>
              {textTooLarge && (
                <span role="alert" className="text-rose-600 font-bold">
                  {tr('Nội dung văn bản vượt quá giới hạn 200 KB. Vui lòng rút gọn bài giảng.')}
                </span>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            <input
              ref={fileInputRef}
              id={fileInputId}
              type="file"
              accept=".pdf,.txt,application/pdf,text/plain"
              onChange={handleFileChange}
              className="sr-only"
            />

            {value.sourceFilename ? (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-black text-emerald-950 truncate">
                      {value.sourceFilename}
                    </div>
                    <div className="text-[11px] font-semibold text-emerald-700">
                      {value.sourceType === 'pdf' ? 'PDF' : 'TXT (UTF-8)'}
                      {fileSize !== null ? ` • ${formatBytes(fileSize)}` : ''}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3 py-1.5 rounded-xl bg-white border border-emerald-200 text-emerald-800 hover:bg-emerald-100 text-xs font-extrabold cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                  >
                    {tr('Đổi file')}
                  </button>
                  <button
                    type="button"
                    onClick={handleRemoveFile}
                    aria-label={tr('Xóa file bài giảng')}
                    className="p-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 hover:bg-rose-100 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ) : (
              <label
                htmlFor={fileInputId}
                className="w-full flex flex-col items-center justify-center gap-1.5 py-6 px-4 rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/80 text-slate-600 hover:border-blue-400 hover:text-blue-700 hover:bg-blue-50/40 transition-colors cursor-pointer focus-within:ring-2 focus-within:ring-blue-500"
              >
                <Upload className="w-6 h-6 text-blue-600" />
                <span className="text-xs font-extrabold">{tr('Chọn file bài giảng PDF hoặc TXT')}</span>
                <span className="text-[11px] font-semibold text-slate-500">
                  {tr('PDF tối đa 4 MB (không đặt mật khẩu) • TXT UTF-8 tối đa 200 KB')}
                </span>
              </label>
            )}

            {fileError && (
              <p role="alert" className="text-xs font-bold text-rose-600 flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{fileError}</span>
              </p>
            )}
          </div>
        )}
      </div>

      {/* Desired Format + AI Suggest Format Button */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor={formatId} className="block text-xs font-extrabold text-slate-700 uppercase tracking-wider">
            {tr('Format đề mong muốn')}
          </label>
          <button
            type="button"
            onClick={handleSuggestFormat}
            disabled={suggesting}
            className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-500 hover:to-amber-600 text-amber-950 font-extrabold text-xs shadow-sm flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600"
          >
            {suggesting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            {suggesting ? tr('Đang gợi ý...') : tr('AI gợi ý format')}
          </button>
        </div>

        <textarea
          id={formatId}
          rows={2}
          value={value.desiredFormat}
          onChange={e => onChange({ ...value, desiredFormat: e.target.value })}
          placeholder={tr('VD: 10 câu trắc nghiệm (6 nhận biết/thông hiểu, 4 vận dụng) hoặc 8 câu trắc nghiệm + 2 câu tự luận ngắn')}
          className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs font-bold text-slate-800 focus:ring-2 focus:ring-blue-500 focus:outline-none placeholder:text-slate-400 placeholder:font-semibold"
        />

        {suggestRationale && (
          <p className="text-[11px] font-semibold text-indigo-800 bg-indigo-50/80 border border-indigo-200/70 rounded-xl p-2.5 leading-relaxed">
            <strong>{tr('Gợi ý AI:')}</strong> {suggestRationale}
          </p>
        )}

        {suggestError && (
          <p role="alert" className="text-xs font-bold text-rose-600 flex items-center gap-1.5">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{suggestError}</span>
          </p>
        )}
      </div>

      {/* Emphasised Topics */}
      <div className="space-y-1.5">
        <label htmlFor={focusId} className="block text-xs font-extrabold text-slate-700 uppercase tracking-wider">
          {tr('Phần trọng tâm giáo viên nhấn mạnh')}
        </label>
        <textarea
          id={focusId}
          rows={3}
          value={value.focusNotes}
          onChange={e => onChange({ ...value, focusNotes: e.target.value })}
          placeholder={tr('VD: Nhấn mạnh công thức trọng tâm, các dạng bài hay sai, định lý cần vận dụng...')}
          className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs font-semibold text-slate-800 focus:ring-2 focus:ring-blue-500 focus:outline-none placeholder:text-slate-400"
        />
      </div>

      {validationError && (
        <div role="alert" className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs font-bold text-rose-700 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{validationError}</span>
        </div>
      )}
    </div>
  );
};
