update public.profiles
set teacher_permissions = teacher_permissions || jsonb_build_object(
  'announcements',
  coalesce(
    teacher_permissions -> 'announcements',
    teacher_permissions -> 'assignments',
    teacher_permissions -> 'materials',
    '{"view": true, "edit": false}'::jsonb
  )
)
where role = 'teacher'
  and not (teacher_permissions ? 'announcements');

create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 1 and 160),
  description text not null check (length(btrim(description)) between 1 and 5000),
  batches text[] not null check (
    cardinality(batches) > 0
    and array_position(batches, '') is null
  ),
  created_by uuid not null references public.profiles(id),
  teacher_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists announcements_batches_idx
  on public.announcements using gin(batches);
create index if not exists announcements_created_at_idx
  on public.announcements(created_at desc);

create or replace function public.set_announcement_author()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    select coalesce(nullif(btrim(full_name), ''), 'Teacher')
      into new.teacher_name
    from public.profiles
    where id = new.created_by;
    if not found then
      raise exception 'Announcement author profile was not found.';
    end if;
  else
    new.created_by := old.created_by;
    new.teacher_name := old.teacher_name;
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists set_announcement_author on public.announcements;
create trigger set_announcement_author
  before insert or update on public.announcements
  for each row execute function public.set_announcement_author();

alter table public.announcements enable row level security;

drop policy if exists "Students and staff can read announcements" on public.announcements;
create policy "Students and staff can read announcements"
  on public.announcements for select
  to authenticated
  using (
    public.has_teacher_permission('announcements', 'view')
    or exists (
      select 1
      from public.profiles student
      where student.id = auth.uid()
        and student.role = 'student'
        and student.approved = true
        and not student.archived
        and announcements.batches && coalesce(student.batch, '{}'::text[])
    )
  );

drop policy if exists "Announcement editors can create announcements" on public.announcements;
create policy "Announcement editors can create announcements"
  on public.announcements for insert
  to authenticated
  with check (
    created_by = auth.uid()
    and public.has_teacher_permission('announcements', 'edit')
  );

drop policy if exists "Announcement editors can update announcements" on public.announcements;
create policy "Announcement editors can update announcements"
  on public.announcements for update
  to authenticated
  using (public.has_teacher_permission('announcements', 'edit'))
  with check (public.has_teacher_permission('announcements', 'edit'));

revoke all on public.announcements from anon, authenticated;
grant select, insert, update on public.announcements to authenticated;
grant all on public.announcements to service_role;
