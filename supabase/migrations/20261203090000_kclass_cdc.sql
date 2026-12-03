-- Reconcile legacy child columns against the live task ID type, without rewriting migration history.
do $$
declare
  task_id public.tasks.id%type;
  task_id_type text := pg_typeof(task_id)::text;
  parent_attnum smallint := (select attnum from pg_attribute
    where attrelid = 'public.tasks'::regclass and attname = 'id' and not attisdropped);
  child_table regclass;
  child_column pg_attribute%rowtype;
begin
  foreach child_table in array array['public.workmap_entries'::regclass, 'public.questions'::regclass] loop
    select * into child_column from pg_attribute
      where attrelid = child_table and attname = 'task_id' and not attisdropped;
    if not found then
      execute format('alter table %s add column task_id %s not null references public.tasks(id) on delete cascade', child_table, task_id_type);
      continue;
    end if;
    if child_column.atttypid <> pg_typeof(task_id)::oid then
      execute format('alter table %s alter column task_id type %s using task_id::text::%s', child_table, task_id_type, task_id_type);
    end if;
    if not exists (select from pg_constraint where conrelid = child_table and contype = 'f'
      and confrelid = 'public.tasks'::regclass and conkey = array[child_column.attnum] and confkey = array[parent_attnum]) then
      execute format('alter table %s add foreign key (task_id) references public.tasks(id) on delete cascade', child_table);
    end if;
  end loop;
end;
$$;

create table if not exists public.class_settings (
  class_id text primary key,
  track text not null check (track in ('toan-ly-anh', 'toan-ly-hoa', 'unweighted')),
  updated_at timestamptz default now()
);

create table if not exists public.time_reports (
  id uuid primary key default gen_random_uuid(),
  class_id text not null,
  subject_id text not null,
  task_key text not null,
  task_title text,
  student_name text not null,
  theory_minutes numeric not null check (theory_minutes > 0),
  actual_minutes numeric not null check (actual_minutes > 0 and actual_minutes <= 600),
  created_at timestamptz default now(),
  unique (class_id, task_key, student_name)
);

do $$
begin
  if not exists (select from pg_attribute where attrelid = 'public.time_reports'::regclass and attname = 'task_id' and not attisdropped) then
    execute format('alter table public.time_reports add column task_id %s references public.tasks(id) on delete set null',
      (select format_type(atttypid, atttypmod) from pg_attribute where attrelid = 'public.tasks'::regclass and attname = 'id' and not attisdropped));
  end if;
end;
$$;

alter table public.tasks add column if not exists is_optional boolean not null default false;
insert into public.class_settings (class_id, track) values
  ('12/22', 'toan-ly-anh'), ('11/13', 'toan-ly-hoa')
on conflict (class_id) do nothing;

-- Add 11/13 to the demo teacher's class list without changing the default selection.
insert into public.teacher_profiles (id, name, school, subject_group, subjects, classes)
select u.id, coalesce(u.raw_user_meta_data->>'name', 'Teacher User'),
       'THPT Chuyên Lê Quý Đôn', 'social', '["Ngữ văn"]'::jsonb, '["12/22", "11/13"]'::jsonb
from auth.users u
where u.email = 'teacher@school.com'
on conflict (id) do update set
  classes = public.teacher_profiles.classes || '["11/13"]'::jsonb,
  updated_at = timezone('utc'::text, now())
where not (public.teacher_profiles.classes ? '11/13');

alter table public.class_settings enable row level security;
alter table public.time_reports enable row level security;
drop policy if exists "Read class settings" on public.class_settings;
drop policy if exists "Add class settings" on public.class_settings;
drop policy if exists "Update class settings" on public.class_settings;
drop policy if exists "Read time reports" on public.time_reports;
drop policy if exists "Add time reports" on public.time_reports;
drop policy if exists "Update time reports" on public.time_reports;
create policy "Read class settings" on public.class_settings for select using (true);
create policy "Add class settings" on public.class_settings for insert with check (true);
create policy "Update class settings" on public.class_settings for update using (true) with check (true);
create policy "Read time reports" on public.time_reports for select using (true);
create policy "Add time reports" on public.time_reports for insert with check (true);
create policy "Update time reports" on public.time_reports for update using (true) with check (true);
grant select, insert, update on public.class_settings, public.time_reports to anon, authenticated;

-- Commit the pending assignment, approved changes to existing tasks, quiz and audit together.
create or replace function public.save_workload_plan(plans jsonb, quiz jsonb, audit jsonb)
returns void language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  plan jsonb;
  assignment jsonb;
  pending jsonb := plans->0->'task';
  teacher text := auth.jwt()->'user_metadata'->>'name';
  assignment_id public.tasks.id%type;
  assignment_deadline public.tasks.deadline%type;
  workmap_task_id public.workmap_entries.task_id%type;
  question_task_id public.questions.task_id%type;
  audit_task_id public.audit_logs.task_id%type;
  audit_deadline public.audit_logs.deadline%type;
begin
  for plan in select value from jsonb_array_elements(plans) loop
    assignment := plan->'task';
    assignment_id := assignment->>'id';
    assignment_deadline := nullif(assignment->>'deadline', '');
    workmap_task_id := assignment->>'id';
    if jsonb_typeof(plan->'entries') is distinct from 'array' or plan->'entries' = '[]'::jsonb then
      raise exception 'Assignment requires at least one workmap entry';
    end if;
    if assignment->>'id' = pending->>'id' then
      insert into tasks (id, title, type, class_id, subject_id, deadline, is_group, is_optional,
                         teacher_name, student_groups, outline, essay_steps, is_outline_approved)
      values (assignment_id, assignment->>'title', assignment->>'type', assignment->>'class_id',
              assignment->>'subject_id', assignment_deadline, coalesce((assignment->>'isGroup')::boolean, false),
              coalesce((assignment->>'is_optional')::boolean, false), teacher,
              nullif(assignment->'student_groups', 'null'::jsonb), nullif(assignment->'outline', 'null'::jsonb),
              nullif(assignment->'essay_steps', 'null'::jsonb),
              coalesce((assignment->>'is_outline_approved')::boolean, false));
    else
      update tasks set deadline = assignment_deadline, is_group = coalesce((assignment->>'isGroup')::boolean, false),
          is_optional = coalesce((assignment->>'is_optional')::boolean, false),
          student_groups = nullif(assignment->'student_groups', 'null'::jsonb),
          essay_steps = nullif(assignment->'essay_steps', 'null'::jsonb)
        where id = assignment_id and class_id = pending->>'class_id';
      if not found then raise exception 'Assignment no longer available'; end if;
      delete from workmap_entries where task_id = workmap_task_id;
      if not found or exists (select 1 from workmap_entries where task_id = workmap_task_id) then
        raise exception 'Could not replace the existing workmap entries';
      end if;
    end if;
    insert into workmap_entries (task_id, date, subject_group, minutes, lu, step_name)
      select workmap_task_id, e.date, e.subject_group, e.minutes, e.lu, e.step_name
      from jsonb_populate_recordset(null::public.workmap_entries, plan->'entries') as e;
  end loop;

  if jsonb_array_length(quiz) > 0 then
    question_task_id := pending->>'id';
    insert into questions (task_id, question_text, options, correct_answer, level, explanation, image_url)
      select question_task_id, q.question_text, q.options, q.correct_answer, q.level, q.explanation, q.image_url
      from jsonb_to_recordset(quiz) as q(question_text text, options jsonb, correct_answer text,
                                         level text, explanation text, image_url text);
  end if;

  if audit is not null then
    audit_task_id := pending->>'id';
    audit_deadline := nullif(pending->>'deadline', '');
    insert into audit_logs (task_id, task_title, class_id, subject_id, teacher_id, teacher_name,
                            deadline, reason, severity, excess_minutes)
    values (audit_task_id, pending->>'title', pending->>'class_id', pending->>'subject_id', auth.uid(),
            teacher, audit_deadline, audit->>'reason', audit->>'severity', (audit->>'excess_minutes')::numeric);
  end if;
end;
$$;
grant execute on function public.save_workload_plan(jsonb, jsonb, jsonb) to anon, authenticated;
