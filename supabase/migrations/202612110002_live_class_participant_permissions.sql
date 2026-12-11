create table if not exists public.live_class_participant_permissions (
  live_class_id uuid not null references public.live_classes(id) on delete cascade,
  participant_id uuid not null references public.profiles(id) on delete cascade,
  can_publish_microphone boolean not null default true,
  can_publish_camera boolean not null default true,
  can_publish_screen boolean not null default true,
  updated_by uuid not null references public.profiles(id),
  updated_at timestamptz not null default now(),
  primary key (live_class_id, participant_id)
);

alter table public.live_class_participant_permissions enable row level security;
revoke all on public.live_class_participant_permissions from anon, authenticated;
grant all on public.live_class_participant_permissions to service_role;
