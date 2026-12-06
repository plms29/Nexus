import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseEnv, promisify } from 'node:util';
import { createClient } from '@supabase/supabase-js';
import { MINUTES_PER_LU } from '../src/lib/engine/calculator';
import { splitIntoGroups } from '../src/lib/engine/group-planner';
import { getSubjectGroup } from '../src/lib/engine/subject-group';
import type { Task } from '../src/lib/engine/types';
import { NOVEMBER_DEMO_BUCKET, NOVEMBER_DEMO_CLASS } from '../src/lib/november-demo';
import {
  ENGLISH_TEST15_MATERIAL,
  FRENCH_TEST15_MATERIAL,
  GEOGRAPHY_TEST15_MATERIAL,
  LITERATURE_MINIQUIZ_QUESTIONS,
  MATH_TEST15_DEFAULT_FORMAT,
  MATH_TEST15_FOCUS_NOTES,
  MATH_WORKMAP_TRAINING_MATERIAL,
  buildFrenchPracticeTest,
  buildGeographyPracticeTest,
} from '../src/lib/test15-presets';
import testFixture from './data/kclass-1222-november.json';

type ReportTopic = keyof typeof testFixture.minutes;
type Entry = [date: string, minutes: number, step?: string];
type DemoTask = {
  id: string;
  subject: string;
  title: string;
  type: Task['type'];
  deadline: string;
  demo: NonNullable<Task['demo']>;
  entries: Entry[];
  file?: string;
};

function date(value: string) {
  return `2026-${value}`;
}

const subjects = {
  math: { subject: 'Toán', teacherMinutes: 30, theory: 34, teacher: 'Lê Văn Phúc' },
  physics: { subject: 'Vật lý', teacherMinutes: 35, theory: 37, teacher: 'Trần Thị Mai' },
  english: { subject: 'Tiếng Anh', teacherMinutes: 30, theory: 40, teacher: 'Nguyễn Hoàng Anh' },
};

function exercise(
  milestone: number,
  phase: 1 | 2,
  subjectKey: keyof typeof subjects,
  week: number,
  topic: string,
  assigned: string,
  due: string,
  workOn: string,
  file: string,
  reportTopic?: ReportTopic,
  extra?: Partial<NonNullable<Task['demo']>>,
): DemoTask {
  const { subject, theory, teacherMinutes } = subjects[subjectKey];
  const id = `${subjectKey}-${week}`;
  return {
    id,
    subject,
    title: `BT${week}: ${topic}`,
    type: 'short_exercise',
    deadline: date(due),
    demo: {
      milestone,
      phase,
      assignedOn: date(assigned),
      teacherMinutes,
      attachment: `12-22/2026-11/${id}.tex`,
      reportKey: reportTopic ? `import:${reportTopic}` : undefined,
      ...extra,
    },
    entries: [[date(workOn), theory]],
    file,
  };
}

const geoPreview = buildGeographyPracticeTest().questions.map(q => ({
  q: q.question,
  options: q.options,
  answer: q.correctAnswer,
}));

const frenchPreview = buildFrenchPracticeTest().questions.slice(0, 6).map(q => ({
  q: q.question,
  options: q.options,
  answer: q.correctAnswer,
}));

/**
 * Đúng 16 mốc sự kiện timeline 10/11/2026 → 05/12/2026 theo Master_Timeline_ExamLoad_Radar_Final.xlsx:
 * - Giai đoạn 1 (Mốc 1–6, Tuần 1–2: 10/11–24/11): Thu thập dữ liệu K-class, không có tranh chấp.
 * - Giai đoạn 2 (Mốc 7–16, Tuần 3–4: 25/11–05/12): Vào form và xảy ra tranh chấp CDC 4 cổng.
 */
export const DEMO_TASKS: DemoTask[] = [
  // === GIAI ĐOẠN 1: TUẦN 1 & 2 (10/11 -> 24/11/2026) ===
  exercise(1, 1, 'math', 1, 'Vector', '11-10', '11-12', '11-12', 'Bài 1 vector.tex', 'Toán:Vector', { theoreticalCDC: 3.5 }),
  exercise(2, 1, 'physics', 1, 'Định luật Charles', '11-11', '11-13', '11-13', 'Bài 1 LÝ định luật charles.tex', 'Vật lý:ĐL Charles', { theoreticalCDC: 3.5 }),
  exercise(3, 1, 'english', 1, 'Urbanization', '11-12', '11-15', '11-15', 'Urbanization tuần 1.tex', 'Tiếng Anh:Urbanization', { theoreticalCDC: 1.0 }),
  exercise(4, 1, 'math', 2, 'Luyện tập Vector', '11-15', '11-17', '11-17', 'Bài 2 luyện tập vector.tex', 'Toán:LT Vector', { theoreticalCDC: 3.5 }),
  exercise(5, 1, 'physics', 2, 'LT Định luật Charles', '11-18', '11-20', '11-20', 'Bài 2 Lý LUYỆN TẬP CHARLES.tex', 'Vật lý:LT ĐL Charles', { theoreticalCDC: 3.5 }),
  {
    id: 'english-calibration-2',
    subject: 'Tiếng Anh',
    title: 'BT2: Green Living',
    type: 'short_exercise',
    deadline: date('11-23'),
    demo: {
      milestone: 6,
      phase: 1,
      assignedOn: date('11-21'),
      teacherMinutes: 30,
      theoreticalCDC: 1.0,
      attachment: '12-22/2026-11/english-3.tex',
      reportKey: 'import:Tiếng Anh:Green Living',
    },
    entries: [[date('11-23'), 40]],
  },

  // === GIAI ĐOẠN 2: TUẦN 3 & 4 (25/11 -> 05/12/2026) ===
  exercise(7, 2, 'math', 3, 'Oxyz', '11-25', '11-27', '11-27', 'bài 3 luyện tập oxyz.tex', 'Toán:Oxyz', { theoreticalCDC: 3.62 }),
  {
    id: 'business',
    subject: 'GDKT&PL',
    title: 'Thuyết trình Ý tưởng Kinh doanh (Nhóm 6 HS)',
    type: 'presentation_group',
    deadline: date('12-01'),
    demo: {
      milestone: 8,
      phase: 2,
      assignedOn: date('11-25'),
      teacherMinutes: 90,
      theoreticalCDC: 3.0,
      protectWindow: '26/11–28/11',
      conflict: 'GV gán 90 phút (hoặc 45p cá nhân chưa tính phụ phí giao tiếp). Nếu không có AI chia tải nhóm, nhiệm vụ sẽ tiêu tốn 105 phút/người gây quá tải ảo.',
      solution: 'Cổng 2 (Cân bằng tải nhóm): AI chia 120 phút tổng dự án ÷ 6 học sinh = 20 phút/người, cộng 25 phút họp & chạy thử (Rehearsal) = 45 phút/người (1.5 LU). Bảo vệ không gian làm nhóm ngày 26–28/11.',
    },
    entries: [
      [date('11-27'), 20, 'Thực hiện phần việc được phân công (120p ÷ 6 HS)'],
      [date('12-01'), 25, 'Phối hợp nhóm và chạy thử (Rehearsal)'],
    ],
  },
  {
    id: 'geography',
    subject: 'Địa lý',
    title: 'Kiểm tra 15p (Bài 7, 8, 9)',
    type: 'test15',
    deadline: date('12-02'),
    demo: {
      milestone: 9,
      phase: 2,
      assignedOn: date('11-25'),
      teacherMinutes: 15,
      theoreticalCDC: 4.0,
      conflict: 'GV chỉ gán 15 phút (thời gian thi trên lớp), không khớp với 45 phút tự ôn 3 bài 7, 8, 9 ở nhà và xung đột trực tiếp mốc chạy thử dự án GDKT&PL.',
      solution: 'Cổng 3 (Tự động hóa ôn tập trước 2 ngày: 30/11 & 01/12): AI tự sinh Mini-Test ôn trọng tâm 15 phút (Bài 7, 8, 9), giảm tải ôn thực tế từ 45 phút xuống 15 phút.',
      aiSampleQuestions: geoPreview,
    },
    entries: [
      [date('11-30'), 15, 'Ôn tự động trước 2 ngày — Bài 7, 8, 9 (Đề ôn #1)'],
      [date('12-01'), 30, 'Ôn tự động trước 1 ngày — Bài 7, 8, 9 (Đề ôn #2)'],
    ],
  },
  exercise(10, 2, 'physics', 3, 'Khí lí tưởng', '11-26', '11-28', '11-27', 'Bài 3 Lý Khí lí tưởng.tex', 'Vật lý:Khí lí tưởng', {
    theoreticalCDC: 3.5,
    conflict: 'Cảnh báo vàng do trùng giai đoạn làm Slide thuyết trình GDKT&PL (26–28/11).',
    solution: 'Cổng 4 (Bảo vệ môn trọng tâm A1, K_track = 1.2): Giữ nguyên bài Vật lý; GDKT&PL đã được cân bằng tải nhóm về 20 phút/người ngày 27/11.',
  }),
  exercise(11, 2, 'math', 4, 'LT Oxyz', '11-28', '11-30', '11-30', 'bài 4 luyện tập oxyz.tex', 'Toán:LT Oxyz', {
    theoreticalCDC: 3.62,
  }),
  {
    id: 'literature',
    subject: 'Ngữ văn',
    title: 'Soạn bài: Chép Truyện truyền kì',
    type: 'short_exercise',
    deadline: date('12-03'),
    demo: {
      milestone: 12,
      phase: 2,
      assignedOn: date('11-30'),
      teacherMinutes: 45,
      theoreticalCDC: 1.17,
      bloomBreakdown: { l1: 35, l2: 7, l3: 3, l4: 0 },
      conflict: 'Cảnh báo Burnout cấp độ đỏ: Trong 3 ngày (02–04/12) lớp có 3 bài kiểm tra liên tiếp, tác vụ chép tay cơ học 60 phút đẩy ngày 03/12 vượt ngưỡng 5.0 LU.',
      solution: 'Cổng 1 (Chuyển đổi định dạng): Vô hiệu hóa yêu cầu chép tay; thay bằng Đọc tài liệu + Mini-Quiz 10 câu trắc nghiệm do AI tự sinh, cắt giảm tải từ 60 phút xuống 20 phút.',
      aiSampleQuestions: LITERATURE_MINIQUIZ_QUESTIONS,
    },
    entries: [[date('12-03'), 60]],
  },
  exercise(13, 2, 'physics', 4, 'LT Khí lí tưởng', '12-01', '12-03', '12-03', 'Bài 4 LT khí lí tưởng.tex', 'Vật lý:LT Khí lí tưởng', {
    theoreticalCDC: 3.5,
    conflict: 'Trùng hạn nộp với Ngữ văn ngày 03/12.',
    solution: 'Cổng 4 (Bảo vệ môn trọng tâm A1): Vì Ngữ văn đã được AI giảm tải tự động từ 60 phút xuống 20 phút (Cổng 1), bài Vật lý được giữ nguyên 100%.',
  }),
  {
    id: 'math-test',
    subject: 'Toán',
    title: 'Kiểm tra 15p (Vector, Oxyz)',
    type: 'test15',
    deadline: date('12-04'),
    demo: {
      milestone: 14,
      phase: 2,
      assignedOn: date('12-01'),
      teacherMinutes: 15,
      theoreticalCDC: 3.62,
      bloomBreakdown: { l1: 7.5, l2: 7.5, l3: 20, l4: 30 },
      lockWorkmapDate: '03/12/2026',
      conflict: 'ƯU TIÊN TRỌNG TÂM THI ĐẠI HỌC: Chỉ số K_class Toán cao (≈ 1.206) cho thấy lớp 12/22 cần tập trung cải thiện nền tảng Toán, đồng thời Toán thuộc tổ hợp trọng tâm thi đại học khối A1 (K_track = 1.2), trùng ngày kiểm tra Tiếng Anh 04/12.',
      solution: 'Cổng 4 (Bảo vệ vùng nhận thức trọng tâm): Khóa lịch (Lock Workmap) ngày 03/12, khuyến nghị các môn khác hạn chế chèn thêm deadline; đặt lịch ôn trước 2 ngày (02/12 & 03/12) và AI tự sinh đề ôn luyện chuẩn 10 câu trắc nghiệm Nhận biết/Thông hiểu + 2 câu tự luận Vận dụng từ 4 đề Toán Workmap.',
    },
    entries: [
      [date('12-02'), 15, 'Ôn tự động trước 2 ngày — Vector & Oxyz (Đề ôn #1)'],
      [date('12-03'), 21.7, 'Ôn tự động trước 1 ngày — Vector & Oxyz (Đề ôn #2)'],
    ],
  },
  {
    id: 'english-test',
    subject: 'Tiếng Anh',
    title: 'Kiểm tra 15p',
    type: 'test15',
    deadline: date('12-04'),
    demo: {
      milestone: 15,
      phase: 2,
      assignedOn: date('12-01'),
      teacherMinutes: 15,
      theoreticalCDC: 1.2,
      optionalStudy: true,
      conflict: 'Xung đột trực tiếp với lịch kiểm tra 15 phút môn Toán (môn trọng tâm thi đại học khối A1) ngày 04/12.',
      solution: 'Cổng 1 (Tối ưu theo năng lực lớp — Optional LU): Bản chất lớp 12/22 là lớp chuyên Anh và K_class = 0.630 cho thấy nền tảng của lớp đã rất vững (chỉ cần ~9 phút ôn). Hệ thống đề xuất chuyển phần ôn Tiếng Anh sang [Optional LU] để học sinh tự luyện linh hoạt thay vì bắt buộc, dành quỹ thời gian tập trung cải thiện môn Toán.',
    },
    entries: [
      [date('12-02'), 15, 'Ôn Tiếng Anh tự chọn (trước 2 ngày)'],
      [date('12-03'), 15, 'Ôn Tiếng Anh tự chọn (trước 1 ngày)'],
    ],
  },
  {
    id: 'french',
    subject: 'Tiếng Pháp',
    title: 'Kiểm tra 15p (Trang phục)',
    type: 'test15',
    deadline: date('12-05'),
    demo: {
      milestone: 16,
      phase: 2,
      assignedOn: date('11-30'),
      teacherMinutes: 15,
      theoreticalCDC: 2.5,
      conflict: 'Điểm rơi vào cuối chuỗi 4 ngày kiểm tra liên tiếp (02–05/12), tích lũy mệt mỏi cao nên dễ quá tải nếu học sinh phải tự ôn chay 30 phút.',
      solution: 'Cổng 2 (Hỗ trợ học thuật tự động trước 2 ngày: 03/12 & 04/12): AI tổng hợp lý thuyết trọng tâm (Từ vựng trang phục, Lượng từ, Tính từ chỉ định) và sinh Mini-Test gồm 10 câu trắc nghiệm + 2 câu tự luận viết lại câu.',
      aiSummary:
        '• Từ vựng: une robe (váy), un pantalon (quần dài), une chemise (áo sơ mi), un tee-shirt, des sandales (dép), des chaussures à talons (giày cao gót), un imperméable (áo mưa).\n• Lượng từ: beaucoup de (nhiều), un peu de (một ít), quelques (một vài), assez de (đủ), trop de (quá nhiều).\n• Tính từ chỉ định: ce (đực), cet (đực trước nguyên âm/h câm), cette (cái), ces (số nhiều).',
      aiSampleQuestions: frenchPreview,
    },
    entries: [
      [date('12-03'), 15, 'Ôn tự động trước 2 ngày — Trang phục (Đề ôn #1)'],
      [date('12-04'), 15, 'Ôn tự động trước 1 ngày — Trang phục (Đề ôn #2)'],
    ],
  },
];

export function taskId(key: string) {
  const hex = createHash('sha256').update(key).digest('hex');
  return `12221126-${hex.slice(0, 4)}-8${hex.slice(4, 7)}-a${hex.slice(7, 10)}-${hex.slice(10, 22)}`;
}

export const NOVEMBER_TEST15_CONFIGS = [
  {
    task_id: taskId('math-test'),
    source_type: 'text' as const,
    source_filename: '4-de-toan-workmap-12-22.tex',
    source_text: MATH_WORKMAP_TRAINING_MATERIAL,
    source_pdf_base64: null,
    desired_format: MATH_TEST15_DEFAULT_FORMAT,
    focus_notes: MATH_TEST15_FOCUS_NOTES,
  },
  {
    task_id: taskId('geography'),
    source_type: 'text' as const,
    source_filename: 'dia-ly-bai-7-8-9.txt',
    source_text: GEOGRAPHY_TEST15_MATERIAL,
    source_pdf_base64: null,
    desired_format: '5 câu trắc nghiệm trọng tâm (Bài 7, 8, 9)',
    focus_notes: 'Dân số Việt Nam 2024, mật độ dân số ĐB sông Hồng & Tây Nguyên, tỉ lệ lao động qua đào tạo 28,4%, khu vực FDI, tỉ lệ đô thị hóa Đông Nam Bộ 62,8%.',
  },
  {
    task_id: taskId('english-test'),
    source_type: 'text' as const,
    source_filename: 'tieng-anh-urbanization-green-living.txt',
    source_text: ENGLISH_TEST15_MATERIAL,
    source_pdf_base64: null,
    desired_format: '10 câu trắc nghiệm từ vựng & ngữ pháp (Optional LU)',
    focus_notes: 'Urbanization, Green Living, double comparatives, verbs with prepositions.',
  },
  {
    task_id: taskId('french'),
    source_type: 'text' as const,
    source_filename: 'tieng-phap-trang-phuc.txt',
    source_text: FRENCH_TEST15_MATERIAL,
    source_pdf_base64: null,
    desired_format: '10 câu trắc nghiệm + 2 câu tự luận (viết lại câu)',
    focus_notes: 'Từ vựng trang phục, lượng từ (beaucoup de, assez de, quelques), tính từ chỉ định (ce, cet, cette, ces) và sắp xếp câu.',
  },
];

function buildNovemberRows(fixture: typeof testFixture) {
  return {
    tasks: DEMO_TASKS.map(({ id, subject, title, deadline, type, demo }) => ({
      id: taskId(id), subject_id: subject, title, deadline, type, demo, class_id: NOVEMBER_DEMO_CLASS,
      teacher_name: Object.values(subjects).find(item => item.subject === subject)?.teacher ?? null,
      is_group: type === 'presentation_group',
      student_groups: type === 'presentation_group' ? splitIntoGroups(fixture.roster, 6, () => 0.5) : null,
    })),
    workmap_entries: DEMO_TASKS.flatMap(({ id, title, subject, entries }) =>
      entries.map(([date, minutes, step_name = title]) => ({
        task_id: taskId(id), date, minutes, step_name, lu: minutes / MINUTES_PER_LU, subject_group: getSubjectGroup(subject),
      }))),
    time_reports: DEMO_TASKS.flatMap(({ demo, subject, entries, title, deadline }) => {
      if (!demo.reportKey) return [];
      const topic = demo.reportKey.slice('import:'.length) as ReportTopic;
      return fixture.minutes[topic].map((actual_minutes, index) => ({
        class_id: NOVEMBER_DEMO_CLASS, subject_id: subject, task_key: demo.reportKey as string, task_id: null,
        task_title: title, student_name: fixture.roster[index], theory_minutes: entries[0][1],
        actual_minutes, reported_on: deadline,
      }));
    }),
  };
}

export const NOVEMBER_ROWS = buildNovemberRows(testFixture);

async function main() {
  const [flag, ...extra] = process.argv.slice(2);
  if (extra.length || (flag && !['--dry-run', '--upload-files', '--db-only'].includes(flag))) {
    throw new Error('Dùng npm run seed:november -- [--dry-run | --upload-files | --db-only]');
  }
  console.log(`${NOVEMBER_ROWS.tasks.length} mốc sự kiện (10/11–05/12/2026), ${NOVEMBER_ROWS.workmap_entries.length} mục Workmap, ${NOVEMBER_ROWS.time_reports.length} báo cáo lớp ${NOVEMBER_DEMO_CLASS}.`);
  if (flag === '--dry-run') return;

  const env = parseEnv(await readFile('.env.local', 'utf8'));
  if (!env.NEXT_PUBLIC_SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) throw new Error('Thiếu cấu hình Supabase trong .env.local.');
  const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);

  if (flag !== '--db-only') {
    const attachments = await Promise.all(DEMO_TASKS.flatMap(task => {
      if (!task.file || !task.demo.attachment) return [];
      const source = join(process.env.NEXUS_ASSIGNMENT_DIR || join(homedir(), 'Downloads'), task.file);
      const target = task.demo.attachment;
      return [readFile(source, 'utf8').then(content => {
        if (!content.includes('\\begin{document}') || !content.includes('\\end{document}')) {
          throw new Error(`File đề LaTeX chưa đầy đủ: ${task.file}`);
        }
        return { id: task.id, target, content };
      })];
    }));
    const storage = db.storage.from(NOVEMBER_DEMO_BUCKET);
    const outputDir = process.env.NEXUS_ASSIGNMENT_PDF_DIR || await mkdtemp(join(tmpdir(), 'nexus-assignment-'));
    const run = promisify(execFile);
    const rendered = [];
    for (const { id, target, content } of attachments) {
      const pdfName = `${id}.pdf`;
      if (!process.env.NEXUS_ASSIGNMENT_PDF_DIR) {
        const input = join(outputDir, `${id}.tex`);
        const fonts = content.replaceAll('{Noto Sans}', process.platform === 'win32' ? '{Arial}' : '{Noto Sans}');
        const withCompatiblePreamble = fonts.replace('[english, bidi=basic, provide=*]', '[english, provide=*]')
          .replace('\\babelprovide[import, onchar=ids fonts]{english}', '');
        await writeFile(input, withCompatiblePreamble);
        await run('tectonic', ['--outdir', outputDir, input], { maxBuffer: 4 * 1024 * 1024 });
      }
      const pdf = await readFile(join(outputDir, pdfName));
      if (pdf.subarray(0, 5).toString() !== '%PDF-') throw new Error(`PDF không hợp lệ: ${pdfName}`);
      rendered.push({ target, content, pdf });
    }
    async function upload(target: string, content: Buffer, contentType: string) {
      const { error } = await storage.upload(target, content, { contentType, upsert: true });
      if (error) throw new Error(`${target}: ${error.message}`);
    }
    await Promise.all(rendered.flatMap(({ target, content, pdf }) => [
      upload(target, Buffer.from(content), 'text/plain; charset=utf-8'),
      upload(target.replace(/\.tex$/, '.pdf'), pdf, 'application/pdf'),
    ]));
    console.log(`Đã tải lên ${rendered.length} cặp .tex gốc và PDF.`);
    if (flag === '--upload-files') return;
  }

  let fixtureData = testFixture;
  try {
    fixtureData = JSON.parse(await readFile('scripts/data/kclass-1222-november.local.json', 'utf8'));
  } catch {
    // Dùng bộ dữ liệu mặc định trong repo nếu không có file local riêng.
  }
  const rows = buildNovemberRows(fixtureData);
  const { error } = await db.rpc('seed_november_12_22', { payload: rows });
  if (error) throw new Error(error.message);

  // Xóa các bản ghi demo November cũ không còn nằm trong 16 mốc chính thức (VD: english-2/3/4 dư thừa).
  const keepIds = new Set(rows.tasks.map(t => t.id));
  const { data: existingDemo, error: fetchErr } = await db
    .from('tasks')
    .select('id')
    .eq('class_id', NOVEMBER_DEMO_CLASS)
    .not('demo', 'is', null);
  if (fetchErr) throw new Error(fetchErr.message);
  const staleIds = (existingDemo ?? [])
    .map(r => String(r.id))
    .filter(id => id.startsWith('12221126-') && !keepIds.has(id));
  if (staleIds.length > 0) {
    const { error: delErr } = await db.from('tasks').delete().in('id', staleIds);
    if (delErr) throw new Error(delErr.message);
    console.log(`Đã dọn ${staleIds.length} bài tập demo cũ ngoài 16 mốc.`);
  }

  // Upsert cấu hình test15 cho cả 4 bài kiểm tra 15p (Toán 4 đề Workmap, Địa lý, Tiếng Anh, Tiếng Pháp).
  const { error: cfgErr } = await db.from('test15_configs').upsert(
    NOVEMBER_TEST15_CONFIGS.map(cfg => ({ ...cfg, updated_at: new Date().toISOString() })),
    { onConflict: 'task_id' }
  );
  if (cfgErr) throw new Error(`test15_configs: ${cfgErr.message}`);

  console.log('Đã cập nhật đúng 16 mốc Workmap (10/11–05/12/2026), dữ liệu hiệu chỉnh và 4 cấu hình kiểm tra 15p.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
