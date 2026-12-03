-- A single RPC replaces the demo fixtures or rolls back the entire seed.
create or replace function public.reseed_class_12_22(payload jsonb)
returns integer language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  seed_pattern constant text := '^12220000-[0-9a-f]{4}-8[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$';
  -- Keep in sync with scripts/data/legacy-seed-1222.json (checked by check:seed).
  legacy_signatures constant jsonb := $legacy_signatures$
[
  ["Tin học","Bài tập lập trình Python: cấu trúc lặp","2026-09-07","Đặng Minh Tuấn"],
  ["Toán","Bài tập Khảo sát hàm số","2026-09-08","Lê Văn Phúc"],
  ["Vật lý","Bài tập Dao động điều hòa","2026-09-08","Trần Thị Mai"],
  ["Tiếng Anh","Unit 2 - Urbanisation: bài tập từ vựng","2026-09-08","Nguyễn Hoàng Anh"],
  ["Hóa học","Bài tập Este - Lipit","2026-09-09","Phạm Quốc Bảo"],
  ["Sinh học","Bài tập quy luật di truyền Menđen","2026-09-09","Võ Thị Hạnh"],
  ["Tin học","Bài tập Python: danh sách và chuỗi","2026-09-09","Đặng Minh Tuấn"],
  ["Toán","Bài tập Hàm số mũ và logarit","2026-09-10","Lê Văn Phúc"],
  ["Lịch sử","Sơ đồ tư duy: Cách mạng tháng Tám năm 1945","2026-09-10","Huỳnh Văn Sơn"],
  ["Vật lý","Thuyết trình nhóm: Ứng dụng của sóng âm trong đời sống","2026-09-12","Trần Thị Mai"],
  ["Hóa học","Bài tập Polime","2026-09-11","Phạm Quốc Bảo"],
  ["Sinh học","Bài tập di truyền quần thể","2026-09-11","Võ Thị Hạnh"],
  ["Tin học","Bài tập Python cơ bản","2026-09-11","Đặng Minh Tuấn"],
  ["Toán","Bài tập Nguyên hàm","2026-09-12","Lê Văn Phúc"],
  ["Sinh học","Bài tập chương Tiến hóa","2026-09-14","Võ Thị Hạnh"],
  ["Toán","Bài tập Tích phân","2026-09-15","Lê Văn Phúc"],
  ["Vật lý","Bài tập Sóng cơ và sóng âm","2026-09-15","Trần Thị Mai"],
  ["Tiếng Anh","Writing task: A letter of application","2026-09-15","Nguyễn Hoàng Anh"],
  ["Ngữ văn","Đọc hiểu: Ai đã đặt tên cho dòng sông?","2026-09-16",null],
  ["Hóa học","Bài tập Amin - Amino axit","2026-09-16","Phạm Quốc Bảo"],
  ["Sinh học","Bài tập Sinh thái học","2026-09-16","Võ Thị Hạnh"],
  ["Tin học","Bài tập Python: hàm và thư viện","2026-09-17","Đặng Minh Tuấn"],
  ["Toán","Đề cương ôn tập giữa kỳ I - phần Đại số","2026-09-17","Lê Văn Phúc"],
  ["Lịch sử","Sơ đồ tư duy: Việt Nam giai đoạn 1945 - 1954","2026-09-17","Huỳnh Văn Sơn"],
  ["Vật lý","Bài tập Điện xoay chiều","2026-09-18","Trần Thị Mai"],
  ["Hóa học","Đề cương ôn tập Hóa học giữa kỳ I","2026-09-18","Phạm Quốc Bảo"],
  ["Toán","Đề cương ôn tập giữa kỳ I - phần Giải tích","2026-09-18","Lê Văn Phúc"],
  ["Sinh học","Ôn tập giữa kỳ I: Di truyền học","2026-09-18","Võ Thị Hạnh"],
  ["Tin học","Bài tập Python: tệp và xử lý dữ liệu","2026-09-18","Đặng Minh Tuấn"]
]
$legacy_signatures$::jsonb;
  current_ids text[];
  stale_ids text[];
  reset_ids text[];
  legacy jsonb;
  changed integer;
begin
  if exists (
    select 1 from unnest(array['tasks', 'approved_legacy', 'workmap_entries', 'questions', 'class_settings', 'time_reports']) as field(name)
    where jsonb_typeof(payload->field.name) is distinct from 'array'
  ) then
    raise exception 'Expected a complete seed payload';
  end if;
  current_ids := array(select item->>'id' from jsonb_array_elements(payload->'tasks') as t(item));
  if cardinality(current_ids) = 0 or exists (
    select 1 from jsonb_array_elements(payload->'tasks') as t(item)
    where item->>'class_id' is distinct from '12/22' or (item->>'id' ~ seed_pattern) is distinct from true
  ) then
    raise exception 'Expected reserved demo task IDs for class 12/22';
  end if;

  stale_ids := array(select id::text from tasks
    where class_id = '12/22' and id::text ~ seed_pattern and not (id::text = any(current_ids))
    for update);
  for legacy in select value from jsonb_array_elements(payload->'approved_legacy') loop
    -- Recheck the selected row under a lock in case it changed after the script read it.
    perform 1 from tasks t
    where t.class_id = '12/22'
      and t.id::text = legacy->>'id'
      and t.id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      and (t.subject_id, t.title, t.deadline::text, t.teacher_name) is not distinct from
          (legacy->>'subject_id', legacy->>'title', legacy->>'deadline', legacy->>'teacher_name')
      and exists (
        select 1 from jsonb_array_elements(legacy_signatures) as allowed(signature)
        where allowed.signature = jsonb_build_array(t.subject_id, t.title, t.deadline::text, t.teacher_name)
      )
    for update;
    if not found then raise exception 'Invalid, changed or missing legacy seed task: %', legacy->>'id'; end if;
    stale_ids := array_append(stale_ids, legacy->>'id');
  end loop;
  reset_ids := current_ids || stale_ids;

  if exists (
    select 1 from jsonb_array_elements((payload->'workmap_entries') || (payload->'questions')) as child(item)
    where (item->>'task_id' = any(current_ids)) is distinct from true
  ) then
    raise exception 'Replacement rows must belong to current demo tasks';
  end if;

  if exists (
    select 1 from jsonb_array_elements(payload->'class_settings') as c(item)
    where (item->>'class_id' in ('12/22', '11/13')) is distinct from true
  ) or exists (
    select 1 from jsonb_array_elements(payload->'time_reports') as r(item)
    where (item->>'class_id' in ('12/22', '11/13') and item->>'task_key' like 'import:%'
      and item->>'task_id' is null) is distinct from true
  ) then
    raise exception 'Expected only demo class settings and imported time reports';
  end if;

  insert into class_settings (class_id, track, updated_at)
    select c.class_id, c.track, now()
    from jsonb_populate_recordset(null::public.class_settings, payload->'class_settings') c
    on conflict (class_id) do update set track = excluded.track, updated_at = excluded.updated_at;

  insert into time_reports (class_id, subject_id, task_key, task_id, task_title, student_name, theory_minutes, actual_minutes)
    select r.class_id, r.subject_id, r.task_key, r.task_id, r.task_title, r.student_name, r.theory_minutes, r.actual_minutes
    from jsonb_populate_recordset(null::public.time_reports, payload->'time_reports') r
    on conflict (class_id, task_key, student_name) do update set
      subject_id = excluded.subject_id, task_title = excluded.task_title,
      theory_minutes = excluded.theory_minutes, actual_minutes = excluded.actual_minutes
    where time_reports.task_id is null;

  insert into tasks (id, title, type, deadline, class_id, subject_id, is_group, is_optional, teacher_name, student_groups)
    select t.id, t.title, t.type, t.deadline, t.class_id, t.subject_id, t.is_group, t.is_optional, t.teacher_name, t.student_groups
    from jsonb_populate_recordset(null::public.tasks, payload->'tasks') t
    on conflict (id) do update set
      title = excluded.title, type = excluded.type, deadline = excluded.deadline, subject_id = excluded.subject_id,
      is_group = excluded.is_group, is_optional = excluded.is_optional, teacher_name = excluded.teacher_name,
      student_groups = excluded.student_groups
    where tasks.class_id = excluded.class_id;
  get diagnostics changed = row_count;
  if changed <> cardinality(current_ids) then raise exception 'A reserved demo task ID belongs to another class'; end if;

  delete from workmap_entries where task_id::text = any(reset_ids);
  delete from questions where task_id::text = any(reset_ids);
  if exists (select 1 from workmap_entries where task_id::text = any(reset_ids))
    or exists (select 1 from questions where task_id::text = any(reset_ids)) then
    raise exception 'Could not replace the existing demo workmap entries and questions';
  end if;
  delete from tasks where class_id = '12/22' and id::text = any(stale_ids);
  get diagnostics changed = row_count;
  if changed <> cardinality(stale_ids) then raise exception 'Could not delete the selected demo tasks'; end if;

  insert into workmap_entries (task_id, date, minutes, lu, subject_group, step_name)
    select e.task_id, e.date, e.minutes, e.lu, e.subject_group, e.step_name
    from jsonb_populate_recordset(null::public.workmap_entries, payload->'workmap_entries') e;
  insert into questions (task_id, question_text, options, correct_answer, level)
    select q.task_id, q.question_text, q.options, q.correct_answer, q.level
    from jsonb_populate_recordset(null::public.questions, payload->'questions') q;

  return changed;
end;
$$;
revoke execute on function public.reseed_class_12_22(jsonb) from public, anon, authenticated;
grant execute on function public.reseed_class_12_22(jsonb) to service_role;
