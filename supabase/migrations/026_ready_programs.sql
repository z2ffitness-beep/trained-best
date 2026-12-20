-- 026: programs made ready for a client before they join (approved by
-- Isaiah, 20 Dec 2026).
--
-- A coach builds a program for someone still on another app, says who it is
-- for (name and email), and it waits. When that person signs up under the
-- coach's code with that email, claim_ready_program() gives them their own
-- copy and makes it active, the same as "Give a program", so they never see
-- an AI-built program first. The coach is told. Nothing existing is changed.

create table if not exists public.ready_programs (
  id               uuid primary key default gen_random_uuid(),
  coach_id         uuid not null references auth.users(id) on delete cascade,
  template_id      uuid not null references public.programs(id) on delete cascade,
  client_name      text not null check (length(trim(client_name)) > 0),
  client_email     text,
  note             text,
  status           text not null default 'waiting' check (status in ('waiting', 'given')),
  given_to         uuid references auth.users(id) on delete set null,
  given_program_id uuid references public.programs(id) on delete set null,
  given_at         timestamptz,
  created_at       timestamptz not null default now()
);

create index if not exists ready_programs_coach_status on public.ready_programs (coach_id, status);
create index if not exists ready_programs_email on public.ready_programs (lower(client_email));

alter table public.ready_programs enable row level security;

create policy "Coaches see their ready programs"
  on public.ready_programs for select using (coach_id = auth.uid());
create policy "Coaches add ready programs"
  on public.ready_programs for insert with check (
    coach_id = auth.uid()
    and exists (select 1 from public.programs p where p.id = template_id and p.coach_id = auth.uid() and p.athlete_id is null)
  );
create policy "Coaches change their ready programs"
  on public.ready_programs for update using (coach_id = auth.uid()) with check (coach_id = auth.uid());
create policy "Coaches remove their ready programs"
  on public.ready_programs for delete using (coach_id = auth.uid());

-- Called by a new client right after signup. Returns the new program's id, or
-- null when nothing is waiting for them.
create or replace function public.claim_ready_program()
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid   uuid := auth.uid();
  v_coach uuid;
  v_name  text;
  v_email text;
  v_rp    public.ready_programs%rowtype;
  v_tpl   public.programs%rowtype;
  v_new   uuid;
begin
  if v_uid is null then return null; end if;

  select coach_id, name into v_coach, v_name from public.profiles where id = v_uid;
  if v_coach is null then return null; end if;

  select email into v_email from auth.users where id = v_uid;
  if v_email is null or length(trim(v_email)) = 0 then return null; end if;

  select * into v_rp
    from public.ready_programs
   where coach_id = v_coach
     and status = 'waiting'
     and lower(trim(client_email)) = lower(trim(v_email))
   order by created_at desc
   limit 1
   for update;
  if not found then return null; end if;

  select * into v_tpl
    from public.programs
   where id = v_rp.template_id and coach_id = v_coach and athlete_id is null;
  if not found then return null; end if;

  insert into public.programs (athlete_id, coach_id, name, weeks, sport, rationale, days, phases)
  values (v_uid, v_coach, v_tpl.name, coalesce(v_tpl.weeks, 6), v_tpl.sport, v_tpl.rationale, v_tpl.days, v_tpl.phases)
  returning id into v_new;

  update public.profiles set active_program_id = v_new where id = v_uid;

  update public.ready_programs
     set status = 'given', given_to = v_uid, given_program_id = v_new, given_at = now()
   where id = v_rp.id;

  insert into public.notifications (user_id, actor_id, kind, title, body, data)
  values (
    v_coach, v_uid, 'client_joined',
    coalesce(nullif(trim(v_name), ''), v_rp.client_name) || ' joined and got their program',
    v_tpl.name,
    jsonb_build_object('athleteId', v_uid, 'programId', v_new, 'readyProgramId', v_rp.id)
  );

  return v_new;
end;
$$;

revoke all on function public.claim_ready_program() from public;
grant execute on function public.claim_ready_program() to authenticated;
