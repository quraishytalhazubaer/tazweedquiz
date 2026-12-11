update public.profiles
set teacher_permissions = teacher_permissions || jsonb_build_object(
  'live_classes',
  '{"view": true, "edit": true}'::jsonb
)
where role = 'teacher'
  and not (teacher_permissions ? 'live_classes');

create table if not exists public.live_classes (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 1 and 160),
  batch text not null check (length(btrim(batch)) > 0),
  room_name text not null unique,
  created_by uuid not null references public.profiles(id),
  status text not null default 'active' check (status in ('active', 'ended')),
  created_at timestamptz not null default now(),
  ended_at timestamptz
);

create index if not exists live_classes_status_created_at_idx
  on public.live_classes(status, created_at desc);
create index if not exists live_classes_batch_idx
  on public.live_classes(batch);

alter table public.live_classes enable row level security;
revoke all on public.live_classes from anon, authenticated;
grant select, insert, update on public.live_classes to authenticated;
grant all on public.live_classes to service_role;

drop policy if exists "Students and staff can read live classes" on public.live_classes;
create policy "Students and staff can read live classes"
  on public.live_classes for select
  to authenticated
  using (
    public.has_teacher_permission('live_classes', 'view')
    or (
      status = 'active'
      and exists (
        select 1
        from public.profiles as student
        where student.id = auth.uid()
          and student.role = 'student'
          and student.approved = true
          and not student.archived
          and coalesce(student.batch, '{}'::text[]) @> array[live_classes.batch]
          and exists (
            select 1
            from public.exam_config
            where coalesce(active_batches, '{}'::text[]) @> array[live_classes.batch]
          )
      )
    )
  );

drop policy if exists "Live class editors can create classes" on public.live_classes;
create policy "Live class editors can create classes"
  on public.live_classes for insert
  to authenticated
  with check (
    created_by = auth.uid()
    and status = 'active'
    and public.has_teacher_permission('live_classes', 'edit')
    and exists (
      select 1
      from public.exam_config
      where coalesce(active_batches, '{}'::text[]) @> array[live_classes.batch]
    )
  );

drop policy if exists "Live class editors can end classes" on public.live_classes;
create policy "Live class editors can end classes"
  on public.live_classes for update
  to authenticated
  using (
    public.has_teacher_permission('live_classes', 'edit')
    and (created_by = auth.uid() or exists (
      select 1
      from public.profiles as staff
      where staff.id = auth.uid()
        and staff.role = 'admin'
        and staff.approved = true
    ))
  )
  with check (
    status = 'ended'
    and public.has_teacher_permission('live_classes', 'edit')
    and (created_by = auth.uid() or exists (
      select 1
      from public.profiles as staff
      where staff.id = auth.uid()
        and staff.role = 'admin'
        and staff.approved = true
    ))
  );
