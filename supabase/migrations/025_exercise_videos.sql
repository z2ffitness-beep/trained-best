-- 025: a short YouTube demo for each exercise (approved by Isaiah, 19 Dec 2026).
--
-- One row per exercise, keyed the same way as exercise_photos (the app's
-- normalizeExerciseName), so an exercise finds its video the way it finds its
-- photo. start_s and end_s cut a long video down to the few seconds that show
-- the movement. status is 'suggested' until a coach taps Keep ('kept'); Swap
-- replaces the row. Nothing existing is changed.

create table if not exists public.exercise_videos (
  name_key     text primary key,
  display_name text not null,
  youtube_id   text not null check (youtube_id ~ '^[A-Za-z0-9_-]{11}$'),
  start_s      integer not null default 0 check (start_s >= 0),
  end_s        integer check (end_s is null or end_s > start_s),
  status       text not null default 'suggested' check (status in ('suggested', 'kept')),
  added_by     uuid references auth.users(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

alter table public.exercise_videos enable row level security;

create policy "Signed-in users can view exercise videos"
  on public.exercise_videos for select
  using (auth.uid() is not null);

create policy "Coaches can add exercise videos"
  on public.exercise_videos for insert
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'coach'));

create policy "Coaches can change exercise videos"
  on public.exercise_videos for update
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'coach'));

create policy "Coaches can remove exercise videos"
  on public.exercise_videos for delete
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'coach'));
