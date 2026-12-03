/**
 * Lịch demo 48 học sinh lớp 12/22, 06–18/09/2026. Chạy với npm run seed:12-22.
 * Workmap lưu phút lý thuyết. Chạy npm run check:seed để kiểm tra tải thực tế.
 * Chạy lại dọn bài demo cũ, đặt lại Workmap/câu hỏi seed và giữ bài giáo viên tự giao.
 * Báo cáo thời gian: 12/22 và 11/13. Xem kế hoạch offline: npm run seed:12-22 -- --dry-run.
 * Sau khi áp ba migration ngày 20261203, dùng --preview để xem ID và số dòng liên quan.
 * Chỉ dùng --delete-legacy=id1,id2 khi đã xác nhận các ID đó thuộc về seed cũ.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';
import { getClassRoster } from '../src/lib/class-roster';
import { calculateQuizDuration, getSecondsPerLevel, MINUTES_PER_LU } from '../src/lib/engine/calculator';
import { splitIntoGroups } from '../src/lib/engine/group-planner';
import { getSubjectGroup } from '../src/lib/engine/subject-group';
import type { ClassTrack, TaskType } from '../src/lib/engine/types';
import class1222 from './data/kclass-1222.json';
import class1113 from './data/kclass-1113.json';
import legacySeed1222 from './data/legacy-seed-1222.json';

export const CLASS_ID = class1222.classId;
export const SEED_TASK_PREFIX = '12220000-';
const calibrationFixtures = [
  { ...class1222, track: 'toan-ly-anh' },
  { ...class1113, track: 'toan-ly-hoa' },
] satisfies ((typeof class1222 | typeof class1113) & { track: ClassTrack })[];

type Entry = [date: string, minutes: number, stepName: string];
type ScheduledTask = [
  subject: string,
  teacher: string | null,
  type: TaskType,
  title: string,
  deadline: string,
  entries: Entry[],
  questions?: QuizQuestion[],
];

type QuizQuestion = {
  question_text: string;
  options: string[];
  correct_answer: string;
  level: 'l1' | 'l2';
};

const urbanisationQuiz = ([
  ['l1', 'What is urbanisation?', ['An increase in farming', 'An increase in the share of people living in urban areas', 'A decrease in population'], 1],
  ['l1', 'Which word means “connected with the countryside”?', ['Coastal', 'Urban', 'Rural'], 2],
  ['l1', 'What is a commuter?', ['A person who regularly travels between home and work', 'A person who builds houses', 'A person who owns a factory'], 0],
  ['l1', 'Which is an example of public transport?', ['A private car', 'A city bus', 'A personal bicycle'], 1],
  ['l1', 'Which word refers to the roads, pipes and other basic systems of a city?', ['Population', 'Migration', 'Infrastructure'], 2],
  ['l2', 'Families move to the city to find work. This is an example of …', ['rural-to-urban migration', 'urban-to-rural migration', 'international tourism'], 0],
  ['l2', 'Choose the best word: Affordable ___ helps workers live closer to their jobs.', ['traffic', 'housing', 'industry'], 1],
  ['l2', 'The streets cannot handle the number of cars during rush hour. What problem does this describe?', ['Water shortage', 'Urban renewal', 'Traffic congestion'], 2],
  ['l2', 'Choose the best word: People were drawn to the city by better job ___.', ['opportunities', 'emissions', 'pollution'], 0],
  ['l2', 'The city is building more parks. Which benefit is most directly related?', ['More private parking', 'More public green space', 'Fewer public facilities'], 1],
  ['l2', 'The population grows faster than the supply of homes. Which problem may follow?', ['Empty schools', 'Fewer residents', 'A housing shortage'], 2],
  ['l2', 'A new train line lets commuters leave their cars at home. What might it help reduce?', ['Road traffic', 'Access to jobs', 'Public transport use'], 0],
  ['l2', 'The neighbourhood is densely populated. What does this mean?', ['Few people live there', 'Many people live in a small area', 'Most residents work in farming'], 1],
  ['l2', 'Which situation shows urban sprawl?', ['A town restores an old market', 'Residents plant trees in a park', 'New suburbs spread into surrounding farmland'], 2],
  ['l2', 'Which change would make a city more walkable?', ['Adding safe pavements and crossings', 'Removing pedestrian crossings', 'Replacing pavements with parking'], 0],
] satisfies [QuizQuestion['level'], string, string[], number][]).map(([level, question_text, options, answer]) => ({
  level, question_text, options, correct_answer: options[answer],
}));

const T = {
  toan: 'Lê Văn Phúc',
  ly: 'Trần Thị Mai',
  hoa: 'Phạm Quốc Bảo',
  sinh: 'Võ Thị Hạnh',
  tin: 'Đặng Minh Tuấn',
  anh: 'Nguyễn Hoàng Anh',
  su: 'Huỳnh Văn Sơn',
};

export const SCHEDULE: ScheduledTask[] = [
  // ---------- CN 06/09 ----------
  ['Tin học', T.tin, 'short_exercise', 'Bài tập lập trình Python: cấu trúc lặp', '2026-09-07',
    [['2026-09-06', 30, 'Viết và chạy thử 5 bài tập vòng lặp']]],

  // ---------- Tuần 07/09 - 13/09 ----------
  ['Toán', T.toan, 'project', 'Dự án nhỏ: Khảo sát hàm số từ dữ liệu thực tế', '2026-09-08',
    [['2026-09-07', 45, 'Mô hình hóa dữ liệu và giải thích bảng biến thiên']]],
  ['Vật lý', T.ly, 'short_exercise', 'Bài tập Dao động điều hòa', '2026-09-08',
    [['2026-09-07', 42, 'Giải bài tập phương trình dao động']]],
  ['Tiếng Anh', T.anh, 'quiz', 'Unit 2 - Urbanisation: trắc nghiệm 15 câu', '2026-09-08',
    [['2026-09-07', calculateQuizDuration(urbanisationQuiz, getSecondsPerLevel('Tiếng Anh')).totalMinutes, 'Làm 15 câu trắc nghiệm từ vựng Unit 2']], urbanisationQuiz],

  ['Hóa học', T.hoa, 'short_exercise', 'Bài tập Este - Lipit', '2026-09-09',
    [['2026-09-08', 52, 'Bài tập danh pháp và tính chất của este']]],
  ['Sinh học', T.sinh, 'short_exercise', 'Bài tập quy luật di truyền Menđen', '2026-09-09',
    [['2026-09-08', 50, 'Giải bài tập lai một và hai cặp tính trạng']]],
  ['Tin học', T.tin, 'short_exercise', 'Bài tập Python: danh sách và chuỗi', '2026-09-09',
    [['2026-09-08', 40, 'Viết và chạy thử 4 bài tập']]],

  ['Toán', T.toan, 'short_exercise', 'Bài tập Hàm số mũ và logarit', '2026-09-10',
    [['2026-09-09', 25, 'Giải bài tập phương trình mũ']]],
  ['Lịch sử', T.su, 'mindmap_short', 'Sơ đồ tư duy: Cách mạng tháng Tám năm 1945', '2026-09-10',
    [['2026-09-09', 60, 'Vẽ sơ đồ tư duy']]],
  ['Vật lý', T.ly, 'presentation_group', 'Thuyết trình nhóm: Ứng dụng của sóng âm trong đời sống', '2026-09-12',
    [
      ['2026-09-09', 15, 'Họp nhóm phân chia công việc và rà soát'],
      ['2026-09-09', 15, 'Tra cứu tài liệu và chọn lọc dẫn chứng'],
      ['2026-09-10', 30, 'Thiết kế slide và hình ảnh minh hoạ'],
      ['2026-09-11', 30, 'Tập duyệt trình bày sản phẩm cùng nhóm'],
    ]],

  ['Hóa học', T.hoa, 'short_exercise', 'Bài tập Polime', '2026-09-11',
    [['2026-09-10', 30, 'Bài tập điều chế và tính chất polime']]],
  ['Sinh học', T.sinh, 'short_exercise', 'Bài tập di truyền quần thể', '2026-09-11',
    [['2026-09-10', 30, 'Giải bài tập cân bằng Hacđi - Vanbec']]],
  ['Tin học', T.tin, 'short_exercise', 'Bài tập Python cơ bản', '2026-09-11',
    [['2026-09-10', 25, 'Viết 3 chương trình nhỏ']]],

  ['Toán', T.toan, 'project', 'Dự án nhỏ: Mô hình chuyển động bằng nguyên hàm', '2026-09-12',
    [['2026-09-11', 45, 'Tìm hàm quãng đường từ vận tốc và kiểm chứng kết quả']]],

  ['Sinh học', T.sinh, 'short_exercise', 'Bài tập chương Tiến hóa', '2026-09-14',
    [['2026-09-12', 30, 'Trả lời câu hỏi về bằng chứng tiến hóa']]],

  // ---------- Tuần 14/09 - 18/09 ----------
  ['Toán', T.toan, 'project', 'Dự án nhỏ: Ước tính diện tích bằng tích phân', '2026-09-15',
    [['2026-09-14', 50, 'Dựng mô hình diện tích và giải thích sai số']]],
  ['Vật lý', T.ly, 'short_exercise', 'Bài tập Sóng cơ và sóng âm', '2026-09-15',
    [['2026-09-14', 35, 'Giải bài tập giao thoa sóng']]],
  ['Tiếng Anh', T.anh, 'short_exercise', 'Writing task: A letter of application', '2026-09-15',
    [['2026-09-14', 30, 'Viết thư xin việc theo dàn ý mẫu']]],

  ['Ngữ văn', null, 'short_exercise', 'Đọc hiểu: Ai đã đặt tên cho dòng sông?', '2026-09-16',
    [['2026-09-15', 45, 'Đọc văn bản và trả lời câu hỏi đọc hiểu']]],
  ['Hóa học', T.hoa, 'short_exercise', 'Bài tập Amin - Amino axit', '2026-09-16',
    [['2026-09-15', 45, 'Bài toán hỗn hợp amino axit']]],
  ['Sinh học', T.sinh, 'short_exercise', 'Bài tập Sinh thái học', '2026-09-16',
    [['2026-09-15', 35, 'Trả lời câu hỏi về quần xã sinh vật']]],

  ['Tin học', T.tin, 'short_exercise', 'Bài tập Python: hàm và thư viện', '2026-09-17',
    [['2026-09-16', 40, 'Viết và chạy thử 4 bài tập']]],
  ['Toán', T.toan, 'short_exercise', 'Đề cương ôn tập giữa kỳ I - phần Đại số', '2026-09-17',
    [['2026-09-16', 25, 'Hoàn thành 15 câu trong đề cương']]],
  ['Lịch sử', T.su, 'mindmap_short', 'Sơ đồ tư duy: Việt Nam giai đoạn 1945 - 1954', '2026-09-17',
    [['2026-09-16', 45, 'Vẽ sơ đồ tư duy']]],

  ['Vật lý', T.ly, 'short_exercise', 'Bài tập Điện xoay chiều', '2026-09-18',
    [['2026-09-17', 45, 'Giải bài tập mạch RLC nối tiếp']]],
  ['Hóa học', T.hoa, 'short_exercise', 'Đề cương ôn tập Hóa học giữa kỳ I', '2026-09-18',
    [['2026-09-17', 40, 'Hoàn thành 20 câu trong đề cương']]],
  ['Toán', T.toan, 'short_exercise', 'Đề cương ôn tập giữa kỳ I - phần Giải tích', '2026-09-18',
    [['2026-09-17', 35, 'Hoàn thành 20 câu trong đề cương']]],

  ['Sinh học', T.sinh, 'short_exercise', 'Ôn tập giữa kỳ I: Di truyền học', '2026-09-18',
    [['2026-09-18', 70, 'Hệ thống lại và luyện các dạng bài di truyền']]],
  ['Tin học', T.tin, 'short_exercise', 'Bài tập Python: tệp và xử lý dữ liệu', '2026-09-18',
    [['2026-09-18', 70, 'Đọc, ghi tệp và thống kê dữ liệu']]],
];

/** PRNG cố định để mỗi lần seed ra cùng một cách chia nhóm cho bài thuyết trình Vật lý */
const seededRandom = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};

// UUID ổn định dành riêng cho seed, không đụng tới các bài có UUID tạo trong ứng dụng.
function seedTaskId(subject: string, title: string) {
  const hex = createHash('sha256').update(JSON.stringify([subject, title])).digest('hex');
  return `${SEED_TASK_PREFIX}${hex.slice(0, 4)}-8${hex.slice(4, 7)}-a${hex.slice(7, 10)}-${hex.slice(10, 22)}`;
}

const roster = getClassRoster(CLASS_ID);
if (!roster) throw new Error(`Chưa có danh sách lớp ${CLASS_ID}`);

const seededSchedule = SCHEDULE.map(([subject, teacher, type, title, deadline, entries, questions = []]) => {
  const id = seedTaskId(subject, title);
  const isGroup = type === 'presentation_group';
  return {
    task: {
      id, title, type, deadline,
      class_id: CLASS_ID,
      subject_id: subject,
      is_group: isGroup,
      is_optional: false,
      teacher_name: teacher,
      student_groups: isGroup ? splitIntoGroups(roster.students, 5, seededRandom(1222)) : null,
    },
    entries: entries.map(([date, minutes, step_name]) => ({
      task_id: id,
      date,
      minutes,
      lu: minutes / MINUTES_PER_LU,
      subject_group: getSubjectGroup(subject),
      step_name,
    })),
    questions: questions.map(question => ({ ...question, task_id: id })),
  };
});

export const SEED_ROWS = {
  class_settings: calibrationFixtures.map(({ classId, track }) => ({ class_id: classId, track })),
  time_reports: calibrationFixtures.flatMap(({ classId, assignments }) =>
    assignments.flatMap(({ subject, topic, theoryMinutes, reports }) =>
      reports.map(({ student, minutes }) => ({
        class_id: classId,
        subject_id: subject,
        task_key: `import:${subject}:${topic}`,
        task_id: null,
        task_title: topic,
        student_name: student,
        theory_minutes: theoryMinutes,
        actual_minutes: minutes,
      })))),
  tasks: seededSchedule.map(({ task }) => task),
  workmap_entries: seededSchedule.flatMap(({ entries }) => entries),
  questions: seededSchedule.flatMap(({ questions }) => questions),
};

type SeedTaskIdentity = Pick<(typeof SEED_ROWS.tasks)[number], 'id' | 'class_id' | 'subject_id' | 'title' | 'deadline' | 'teacher_name'>;
const currentSeedIds = new Set(SEED_ROWS.tasks.map(task => task.id));
// The old Literature demo row for teacher@school.com stored a null teacher_name.
const legacySignatures = new Set(legacySeed1222.map(row => JSON.stringify(row)));
const seedUuid = new RegExp(`^${SEED_TASK_PREFIX}[0-9a-f]{4}-8[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$`);
const legacyUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function isLegacyCandidate(task: SeedTaskIdentity) {
  return task.class_id === CLASS_ID && legacyUuid.test(task.id)
    && legacySignatures.has(JSON.stringify([task.subject_id, task.title, task.deadline, task.teacher_name]));
}

export function isStaleSeedTask(task: SeedTaskIdentity, approvedLegacyIds: ReadonlySet<string> = new Set()) {
  if (task.class_id !== CLASS_ID || currentSeedIds.has(task.id)) return false;
  return seedUuid.test(task.id) || (approvedLegacyIds.has(task.id) && isLegacyCandidate(task));
}

function printSeedPlan() {
  console.log(`Dry run (offline). Automatically delete stale reserved UUIDv8 tasks (${SEED_TASK_PREFIX}*) in ${CLASS_ID} not in the upsert list.`);
  console.log('Legacy metadata matches are only candidates. Use --preview to see IDs and child counts, then --delete-legacy=id1,id2 to approve exact IDs.');
  console.table(legacySeed1222.map(([subject_id, title, deadline, teacher_name]) => ({ subject_id, title, deadline, teacher_name })));
  console.log('Delete existing workmap_entries and questions by task_id for stale and current seed tasks.');
  console.log(`Upsert ${SEED_ROWS.tasks.length} tasks by ID:`);
  console.table(SEED_ROWS.tasks.map(({ id, subject_id, title, deadline }) => ({ id, subject_id, title, deadline })));
  console.log(`Insert ${SEED_ROWS.workmap_entries.length} workmap_entries and ${SEED_ROWS.questions.length} questions.`);
  console.log('Upsert class settings and imported reports:');
  console.table(SEED_ROWS.class_settings.map(settings => ({
    ...settings, time_reports: SEED_ROWS.time_reports.filter(row => row.class_id === settings.class_id).length,
  })));
}

async function main() {
  const flags = process.argv.slice(2);
  const preview = flags.includes('--preview');
  const dryRun = flags.includes('--dry-run');
  const deleteFlags = flags.filter(flag => flag.startsWith('--delete-legacy='));
  if (flags.some(flag => flag !== '--preview' && flag !== '--dry-run' && !deleteFlags.includes(flag))
    || deleteFlags.length > 1 || (preview && dryRun) || (deleteFlags.length && (preview || dryRun))) {
    throw new Error('Usage: npm run seed:12-22 -- [--dry-run | --preview | --delete-legacy=id1,id2]');
  }
  const approvedIds = new Set(deleteFlags.length ? deleteFlags[0].slice('--delete-legacy='.length).split(',') : []);
  if ([...approvedIds].some(id => !legacyUuid.test(id))) throw new Error('Pass exact legacy UUIDv4 IDs from --preview.');
  if (dryRun) return printSeedPlan();

  const env = existsSync('.env.local') ? parseEnv(readFileSync('.env.local', 'utf8')) : {};
  const key = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const url = env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  if (!key) throw new Error('Thiếu SUPABASE_SERVICE_ROLE_KEY trong .env.local');
  if (!url) throw new Error('Thiếu NEXT_PUBLIC_SUPABASE_URL trong .env.local');
  const { createClient } = await import('@supabase/supabase-js');
  const supabase = createClient(url, key);

  const targets: SeedTaskIdentity[] = [];
  if (preview || approvedIds.size) {
    let afterId: string | undefined;
    for (;;) {
      const query = supabase.from('tasks')
        .select('id,class_id,subject_id,title,deadline,teacher_name')
        .eq('class_id', CLASS_ID)
        .order('id').limit(100);
      if (approvedIds.size) query.in('id', [...approvedIds]);
      const { data, error } = await (afterId ? query.gt('id', afterId) : query);
      if (error) throw new Error(`tasks lookup: ${error.message}`);
      if (!data.length) break;
      targets.push(...data.filter(task => preview
        ? isLegacyCandidate(task) || isStaleSeedTask(task) || currentSeedIds.has(task.id)
        : isStaleSeedTask(task, approvedIds)));
      afterId = data[data.length - 1].id;
    }
  }

  if (preview) {
    const children = ['workmap_entries', 'questions', 'time_reports', 'test15_configs', 'test15_practice_tests'] as const;
    console.log('Read-only preview. Legacy candidates are not deleted unless their exact IDs are approved.');
    console.log('Task deletion cascades to test15 rows and clears the task_id on time reports. Reset only replaces Workmap and questions.');
    const rows = [];
    for (const task of targets) {
      const reset = currentSeedIds.has(task.id);
      const counts = await Promise.all(children.map(async table => {
        if (reset && table !== 'workmap_entries' && table !== 'questions') return [table, 0];
        const { count, error } = await supabase.from(table).select('*', { head: true, count: 'exact' }).eq('task_id', task.id);
        if (error || count === null) throw new Error(`${table} count for ${task.id}: ${error?.message ?? 'count unavailable'}`);
        return [table, count];
      }));
      rows.push({ ...task, action: reset ? 'reset children' : isLegacyCandidate(task) ? 'legacy candidate' : 'delete stale seed', ...Object.fromEntries(counts) });
    }
    console.table(rows);
    return;
  }

  const matched = new Set(targets.map(task => task.id));
  const unmatched = [...approvedIds].filter(id => !matched.has(id));
  if (unmatched.length) throw new Error(`Not current legacy candidates: ${unmatched.join(', ')}. No changes made.`);
  const { data: deleted, error } = await supabase.rpc('reseed_class_12_22', {
    payload: { ...SEED_ROWS, approved_legacy: targets },
  });
  if (error) throw new Error(`reseed_class_12_22: ${error.message} (requires 20261203110000_seed_class_12_22.sql)`);
  console.log(`Đã dọn ${deleted} bài demo cũ và seed ${SEED_ROWS.tasks.length} bài lớp ${CLASS_ID}, ${SEED_ROWS.time_reports.length} báo cáo thời gian cho hai lớp.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(err => {
    console.error('Seed thất bại:', err.message ?? err);
    process.exitCode = 1;
  });
}
