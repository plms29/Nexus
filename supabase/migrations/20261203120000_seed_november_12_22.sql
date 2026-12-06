alter table public.tasks add column if not exists demo jsonb;
alter table public.time_reports add column if not exists reported_on date;

insert into storage.buckets (id, name, public)
values ('nexus-assignments', 'nexus-assignments', false)
on conflict (id) do nothing;

drop policy if exists "Read Nexus assignment files" on storage.objects;
create policy "Read Nexus assignment files" on storage.objects
for select to authenticated using (bucket_id = 'nexus-assignments');

create or replace function public.seed_november_12_22(payload jsonb)
returns void language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  task_ids text[];
  affected integer;
begin
  perform pg_advisory_xact_lock(hashtext('nexus.seed.november.12/22'));
  task_ids := array(select item->>'id' from jsonb_array_elements(payload->'tasks') as rows(item));
  if cardinality(task_ids) = 0 or exists (
    select 1 from jsonb_array_elements(payload->'tasks') as rows(item)
    where item->>'class_id' is distinct from '12/22'
      or (item->>'id' ~ '^12221126-[0-9a-f]{4}-8[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$') is distinct from true
  ) or exists (
    select 1 from jsonb_array_elements(payload->'workmap_entries') as rows(item)
    where (item->>'task_id' = any(task_ids)) is distinct from true
  ) or exists (
    select 1 from jsonb_array_elements(payload->'time_reports') as rows(item)
    where (item->>'class_id' = '12/22' and item->>'task_key' like 'import:%'
      and item->>'task_id' is null and item->>'reported_on' between '2026-11-10' and '2026-12-04') is distinct from true
  ) then
    raise exception 'Expected November demo rows for class 12/22';
  end if;

  insert into public.tasks (id, title, type, deadline, class_id, subject_id, is_group, teacher_name, student_groups, demo)
    select t.id, t.title, t.type, t.deadline, t.class_id, t.subject_id, t.is_group, t.teacher_name, t.student_groups, t.demo
    from jsonb_populate_recordset(null::public.tasks, payload->'tasks') t
    on conflict (id) do update set title = excluded.title, type = excluded.type, deadline = excluded.deadline,
      subject_id = excluded.subject_id, is_group = excluded.is_group, teacher_name = excluded.teacher_name,
      student_groups = excluded.student_groups, demo = excluded.demo
    where tasks.class_id = excluded.class_id and tasks.demo is not null;
  get diagnostics affected = row_count;
  if affected <> cardinality(task_ids) then raise exception 'Task ID belongs to another assignment'; end if;

  delete from public.workmap_entries where task_id::text = any(task_ids);
  insert into public.workmap_entries (task_id, date, minutes, lu, subject_group, step_name)
    select e.task_id, e.date, e.minutes, e.lu, e.subject_group, e.step_name
    from jsonb_populate_recordset(null::public.workmap_entries, payload->'workmap_entries') e;

  -- Replace the old imported sample for the same topic. Live student reports use the task UUID.
  insert into public.time_reports (class_id, subject_id, task_key, task_title, student_name, theory_minutes, actual_minutes, reported_on)
    select r.class_id, r.subject_id, r.task_key, r.task_title, r.student_name, r.theory_minutes, r.actual_minutes, r.reported_on
    from jsonb_populate_recordset(null::public.time_reports, payload->'time_reports') r
    on conflict (class_id, task_key, student_name) do update set subject_id = excluded.subject_id,
      task_title = excluded.task_title, theory_minutes = excluded.theory_minutes,
      actual_minutes = excluded.actual_minutes, reported_on = excluded.reported_on
    where time_reports.task_id is null;
  -- Drop superseded synthetic rows whose student spelling changed in the new roster.
  delete from public.time_reports
    where class_id = '12/22' and reported_on is null and task_id is null
      and task_key in (select item->>'task_key' from jsonb_array_elements(payload->'time_reports') as rows(item));
end;
$$;
revoke execute on function public.seed_november_12_22(jsonb) from public, anon, authenticated;
grant execute on function public.seed_november_12_22(jsonb) to service_role;
