create table if not exists public.assignment_push_notifications (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.assignments(id) on delete cascade,
  assignment_title text not null,
  recipients jsonb not null default '[]'::jsonb
    check (jsonb_typeof(recipients) = 'array'),
  sent integer not null default 0 check (sent >= 0),
  failed integer not null default 0 check (failed >= 0),
  subscribed integer not null default 0 check (subscribed >= 0),
  created_at timestamptz not null default now()
);

create index if not exists assignment_push_notifications_created_at_idx
  on public.assignment_push_notifications(created_at desc);

alter table public.assignment_push_notifications enable row level security;

drop policy if exists "Assignment editors can read push notification history"
  on public.assignment_push_notifications;
create policy "Assignment editors can read push notification history"
  on public.assignment_push_notifications for select
  to authenticated
  using (public.has_teacher_permission('assignments', 'edit'));

revoke all on public.assignment_push_notifications from anon, authenticated;
grant select on public.assignment_push_notifications to authenticated;
grant all on public.assignment_push_notifications to service_role;
