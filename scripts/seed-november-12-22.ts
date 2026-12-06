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
  english: { subject: 'Tiếng Anh', teacherMinutes: 40, theory: 40, teacher: 'Nguyễn Hoàng Anh' },
};

function exercise(subjectKey: keyof typeof subjects, week: number, topic: string, assigned: string, due: string,
  workOn: string, file: string, reportTopic?: ReportTopic): DemoTask {
  const { subject, theory, teacherMinutes } = subjects[subjectKey];
  const id = `${subjectKey}-${week}`;
  return {
    id, subject, title: id === 'english-2' ? 'Luyện tập thêm: Urbanization' : `BT${week}: ${topic}`,
    type: 'short_exercise', deadline: date(due),
    demo: { assignedOn: date(assigned), teacherMinutes, attachment: `12-22/2026-11/${id}.tex`,
      reportKey: reportTopic ? `import:${reportTopic}` : undefined },
    entries: [[date(workOn), theory]],
    file,
  };
}

export const DEMO_TASKS: DemoTask[] = [
  exercise('math', 1, 'Vector', '11-10', '11-12', '11-12', 'Bài 1 vector.tex', 'Toán:Vector'),
  exercise('physics', 1, 'Định luật Charles', '11-11', '11-13', '11-13', 'Bài 1 LÝ định luật charles.tex', 'Vật lý:ĐL Charles'),
  exercise('english', 1, 'Urbanization', '11-12', '11-15', '11-15', 'Urbanization tuần 1.tex', 'Tiếng Anh:Urbanization'),
  exercise('math', 2, 'Luyện tập Vector', '11-15', '11-17', '11-17', 'Bài 2 luyện tập vector.tex', 'Toán:LT Vector'),
  exercise('physics', 2, 'LT Định luật Charles', '11-18', '11-20', '11-20', 'Bài 2 Lý LUYỆN TẬP CHARLES.tex', 'Vật lý:LT ĐL Charles'),
  exercise('english', 2, 'Urbanization', '11-21', '11-23', '11-23', 'urbanization tuần 2.tex'),
  {
    id: 'english-calibration-2', subject: 'Tiếng Anh', title: 'BT2: Green Living', type: 'short_exercise',
    deadline: date('11-23'),
    demo: { assignedOn: date('11-21'), teacherMinutes: 40, reportKey: 'import:Tiếng Anh:Green Living' },
    entries: [[date('11-23'), 40]],
  },
  exercise('math', 3, 'Oxyz', '11-25', '11-27', '11-27', 'bài 3 luyện tập oxyz.tex', 'Toán:Oxyz'),
  exercise('physics', 3, 'Khí lí tưởng', '11-26', '11-28', '11-27', 'Bài 3 Lý Khí lí tưởng.tex', 'Vật lý:Khí lí tưởng'),
  exercise('english', 3, 'Green Living', '11-25', '11-29', '11-29', 'Green living tuần 3.tex'),
  exercise('math', 4, 'LT Oxyz', '11-28', '11-30', '11-30', 'bài 4 luyện tập oxyz.tex', 'Toán:LT Oxyz'),
  exercise('physics', 4, 'LT Khí lí tưởng', '12-01', '12-03', '12-03', 'Bài 4 LT khí lí tưởng.tex', 'Vật lý:LT Khí lí tưởng'),
  exercise('english', 4, 'Green Living', '11-30', '12-04', '12-03', 'Green living tuần 4.tex'),
  {
    id: 'business', subject: 'GDKT&PL', title: 'Thuyết trình Ý tưởng Kinh doanh', type: 'presentation_group', deadline: date('12-01'),
    demo: { assignedOn: date('11-25'), teacherMinutes: 90,
      conflict: 'Ước lượng của giáo viên chưa phản ánh tải sau khi chia đều việc cho 6 học sinh.',
      solution: 'Chia 120 phút thực thi cho 6 học sinh, cộng 25 phút phối hợp và chạy thử. Mỗi học sinh cần 45 phút.' },
    entries: [[date('11-27'), 20, 'Thực hiện phần việc được giao'], [date('12-01'), 25, 'Phối hợp và chạy thử']],
  },
  {
    id: 'geography', subject: 'Địa lý', title: 'Kiểm tra 15p (Bài 7, 8, 9)', type: 'test15', deadline: date('12-02'),
    demo: { assignedOn: date('11-25'), teacherMinutes: 15,
      conflict: '15 phút kiểm tra trên lớp, 45 phút ôn ba bài ở nhà và trùng ngày chạy thử thuyết trình GDKT&PL.',
      solution: 'Dùng mini-test ôn trọng tâm 15 phút trước ngày kiểm tra 2 ngày. Thời lượng ôn dự kiến giảm từ 45 xuống 15 phút.' },
    entries: [[date('12-01'), 45, 'Ôn Bài 7, 8, 9']],
  },
  {
    id: 'literature', subject: 'Ngữ văn', title: 'Soạn bài: Chép Truyện truyền kì', type: 'short_exercise', deadline: date('12-03'),
    demo: { assignedOn: date('11-30'), teacherMinutes: 45,
      conflict: 'Trùng hạn bài Vật lý và buổi ôn kiểm tra Toán, Tiếng Anh.',
      solution: 'Chuyển sang đọc tài liệu và làm mini-quiz 10 câu. Tải dự kiến giảm từ 60 xuống 20 phút.' },
    entries: [[date('12-03'), 60]],
  },
  {
    id: 'math-test', subject: 'Toán', title: 'Kiểm tra 15p (Vector, Oxyz)', type: 'test15', deadline: date('12-04'),
    demo: { assignedOn: date('12-01'), teacherMinutes: 15,
      conflict: 'Trùng ngày kiểm tra Tiếng Anh và ngày ôn có nhiều bài đến hạn.',
      solution: 'Giữ thời gian ôn Vector và Oxyz, giảm tải ở bài có CDC thấp hơn.' },
    entries: [[date('12-03'), 21.7, 'Ôn Vector và Oxyz']],
  },
  {
    id: 'english-test', subject: 'Tiếng Anh', title: 'Kiểm tra 15p', type: 'test15', deadline: date('12-04'),
    demo: { assignedOn: date('12-01'), teacherMinutes: 15, optionalStudy: true,
      conflict: 'Trùng ngày kiểm tra Toán.',
      solution: 'Cân nhắc chuyển phần ôn thêm sang tuỳ chọn. Vẫn giữ lịch kiểm tra trên lớp.' },
    entries: [[date('12-03'), 15, 'Ôn Tiếng Anh']],
  },
  {
    id: 'french', subject: 'Tiếng Pháp', title: 'Kiểm tra 15p (Trang phục)', type: 'test15', deadline: date('12-05'),
    demo: { assignedOn: date('11-30'), teacherMinutes: 15,
      conflict: 'Nằm cuối chuỗi kiểm tra liên tiếp.',
      solution: 'Dùng mini-test ôn từ vựng trang phục, lượng từ và tính từ chỉ định.' },
    entries: [[date('12-04'), 30, 'Ôn chủ đề Trang phục']],
  },
];

function taskId(key: string) {
  const hex = createHash('sha256').update(key).digest('hex');
  return `12221126-${hex.slice(0, 4)}-8${hex.slice(4, 7)}-a${hex.slice(7, 10)}-${hex.slice(10, 22)}`;
}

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
  if (extra.length || (flag && !['--dry-run', '--upload-files'].includes(flag))) {
    throw new Error('Dùng npm run seed:november -- [--dry-run | --upload-files]');
  }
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
  console.log(`${NOVEMBER_ROWS.tasks.length} bài, ${attachments.length} đề, ${NOVEMBER_ROWS.time_reports.length} báo cáo lớp ${NOVEMBER_DEMO_CLASS}.`);
  if (flag === '--dry-run') return;
  const fixturePath = 'scripts/data/kclass-1222-november.local.json';
  const rows = flag === '--upload-files' ? null : buildNovemberRows(JSON.parse(await readFile(fixturePath, 'utf8')));

  const env = parseEnv(await readFile('.env.local', 'utf8'));
  if (!env.NEXT_PUBLIC_SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) throw new Error('Thiếu cấu hình Supabase trong .env.local.');
  const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY);
  const storage = db.storage.from(NOVEMBER_DEMO_BUCKET);
  const outputDir = process.env.NEXUS_ASSIGNMENT_PDF_DIR || await mkdtemp(join(tmpdir(), 'nexus-assignment-'));
  const run = promisify(execFile);
  const rendered = [];
  for (const { id, target, content } of attachments) {
    const pdfName = `${id}.pdf`;
    if (!process.env.NEXUS_ASSIGNMENT_PDF_DIR) {
      const input = join(outputDir, `${id}.tex`);
      const fonts = content.replaceAll('{Noto Sans}', process.platform === 'win32' ? '{Arial}' : '{Noto Sans}');
      // The English sources request LuaTeX bidi support. Tectonic runs XeTeX.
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
  if (!rows) return;
  const { error } = await db.rpc('seed_november_12_22', { payload: rows });
  if (error) throw new Error(error.message);
  console.log('Đã cập nhật Workmap và dữ liệu hiệu chỉnh.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
