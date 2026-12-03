-- 15-minute test feature: teacher source config and student practice tests.
-- Demo-level RLS policies matching 20261203090000_kclass_cdc.sql.

create table if not exists public.test15_configs (
  source_type text not null default 'text' check (source_type in ('text', 'txt', 'pdf')),
  source_filename text,
  source_text text,
  source_pdf_base64 text,
  desired_format text not null default '',
  focus_notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.test15_practice_tests (
  id uuid primary key default gen_random_uuid(),
  student_name text not null default '',
  title text not null,
  duration_seconds integer not null default 900 check (duration_seconds > 0),
  questions jsonb not null,
  missing_topics jsonb not null default '[]'::jsonb,
  score integer,
  total_questions integer,
  submitted_at timestamptz,
  created_at timestamptz not null default now()
);

do $$
declare
  task_id_type text := (select format_type(atttypid, atttypmod) from pg_attribute
    where attrelid = 'public.tasks'::regclass and attname = 'id' and not attisdropped);
begin
  if not exists (select from pg_attribute where attrelid = 'public.test15_configs'::regclass and attname = 'task_id' and not attisdropped) then
    execute format('alter table public.test15_configs add column task_id %s primary key references public.tasks(id) on delete cascade', task_id_type);
  end if;
  if not exists (select from pg_attribute where attrelid = 'public.test15_practice_tests'::regclass and attname = 'task_id' and not attisdropped) then
    execute format('alter table public.test15_practice_tests add column task_id %s not null references public.tasks(id) on delete cascade', task_id_type);
  end if;
end;
$$;

create index if not exists test15_practice_tests_task_id_idx
  on public.test15_practice_tests (task_id, created_at desc);

alter table public.test15_configs enable row level security;
alter table public.test15_practice_tests enable row level security;

-- shortcut: demo-level open RLS without auth (science-fair demo scope); practice history is filtered by student_name on the client.
drop policy if exists "Read test15 configs" on public.test15_configs;
drop policy if exists "Add test15 configs" on public.test15_configs;
drop policy if exists "Update test15 configs" on public.test15_configs;
drop policy if exists "Delete test15 configs" on public.test15_configs;
create policy "Read test15 configs" on public.test15_configs for select using (true);
create policy "Add test15 configs" on public.test15_configs for insert with check (true);
create policy "Update test15 configs" on public.test15_configs for update using (true) with check (true);
create policy "Delete test15 configs" on public.test15_configs for delete using (true);

drop policy if exists "Read test15 practice tests" on public.test15_practice_tests;
drop policy if exists "Add test15 practice tests" on public.test15_practice_tests;
drop policy if exists "Update test15 practice tests" on public.test15_practice_tests;
drop policy if exists "Delete test15 practice tests" on public.test15_practice_tests;
create policy "Read test15 practice tests" on public.test15_practice_tests for select using (true);
create policy "Add test15 practice tests" on public.test15_practice_tests for insert with check (true);
create policy "Update test15 practice tests" on public.test15_practice_tests for update using (true) with check (true);
create policy "Delete test15 practice tests" on public.test15_practice_tests for delete using (true);

grant select, insert, update, delete on public.test15_configs, public.test15_practice_tests to anon, authenticated;

-- Atomically reschedule an existing assignment (e.g., moving a 15-minute test date) and replace its workmap entries,
-- along with any approved CDC adjustments to sibling tasks and optional override audit log.
create or replace function public.update_workload_plan(plans jsonb, audit jsonb)
returns void language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  plan jsonb;
  assignment jsonb;
  pending jsonb := plans->0->'task';
  teacher text := auth.jwt()->'user_metadata'->>'name';
  assignment_id public.tasks.id%type;
  assignment_deadline public.tasks.deadline%type;
  workmap_task_id public.workmap_entries.task_id%type;
  audit_task_id public.audit_logs.task_id%type;
  audit_deadline public.audit_logs.deadline%type;
begin
  if jsonb_typeof(plans) is distinct from 'array' or jsonb_array_length(plans) = 0 then
    raise exception 'At least one schedule plan is required';
  end if;

  for plan in select value from jsonb_array_elements(plans) loop
    assignment := plan->'task';
    assignment_id := assignment->>'id';
    assignment_deadline := nullif(assignment->>'deadline', '');
    workmap_task_id := assignment->>'id';
    if jsonb_typeof(plan->'entries') is distinct from 'array' or plan->'entries' = '[]'::jsonb then
      raise exception 'Assignment requires at least one workmap entry';
    end if;

    if assignment->>'id' = pending->>'id' then
      update tasks set
        title = coalesce(nullif(assignment->>'title', ''), title),
        class_id = coalesce(nullif(assignment->>'class_id', ''), class_id),
        subject_id = coalesce(nullif(assignment->>'subject_id', ''), subject_id),
        deadline = assignment_deadline,
        is_group = coalesce((assignment->>'isGroup')::boolean, false),
        is_optional = coalesce((assignment->>'is_optional')::boolean, false),
        student_groups = nullif(assignment->'student_groups', 'null'::jsonb),
        essay_steps = nullif(assignment->'essay_steps', 'null'::jsonb)
      where id = assignment_id;
      if not found then raise exception 'Assignment no longer available'; end if;
      delete from workmap_entries where task_id = workmap_task_id;
      if exists (select 1 from workmap_entries where task_id = workmap_task_id) then
        raise exception 'Could not replace the existing workmap entries';
      end if;
    else
      update tasks set
        deadline = assignment_deadline,
        is_group = coalesce((assignment->>'isGroup')::boolean, false),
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
grant execute on function public.update_workload_plan(jsonb, jsonb) to anon, authenticated;
