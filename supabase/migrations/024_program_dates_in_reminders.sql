-- 024: nothing is reminded outside a program's own weeks, and a coach hears
-- a week before a client's program runs out (Isaiah, approved 9 Dec).
--
-- Weekdays repeated for ever in the database too: a program starting on
-- Monday 14 Dec sent "Training today" the week before, and programs that had
-- ended (Lia's on 28 Oct, Fabian's on 29 Nov) kept sending daily reminders.
-- The app already stops at a program's dates; this does the same for:
--   notify_athlete_reminders   7 am "Training today", 6 pm "still there"
--   notify_coach_digests       7 am today, 8 pm missed, Monday check-in
-- and adds:
--   program_ending             9 am, to the coach, 7 days before the last day
--                              (switch: profiles.intake.notify.ending = false)
-- Nothing is dropped or changed in any table but the kind check, which gets
-- one more value.

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind = any (array[
  'session_completed', 'session_due', 'coach_message', 'program_changed', 'session_confirmed',
  'sessions_today', 'session_today', 'session_note',
  'message', 'session_reminder', 'session_missed',
  'coach_today', 'coach_missed', 'coach_checkin', 'client_joined',
  'program_ending'
]));

-- A date inside a program: on or after its start, and no later than the last
-- day of its last week. No start date means no edges, as in the app.
create or replace function public.program_runs_on(p_started date, p_weeks integer, p_date date)
returns boolean
language sql
immutable
set search_path = public
as $$
  select p_started is null
      or (p_date >= p_started
          and (coalesce(p_weeks, 0) < 1 or p_date <= p_started + p_weeks * 7 - 1));
$$;

create or replace function public.notify_athlete_reminders()
returns integer
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  r       record;
  d       jsonb;
  v_tz    text;
  v_now   timestamp;
  v_today date;
  v_hour  int;
  sent    integer := 0;
begin
  for r in
    select p.id, p.intake, g.days, g.started_on, g.weeks
      from profiles p
      join programs g on g.id = p.active_program_id
     where p.role in ('athlete', 'athlete_coached')
       and coalesce(p.intake->'notify'->>'reminders', 'true') <> 'false'
  loop
    v_tz := coalesce(nullif(r.intake->>'timezone', ''), 'America/Toronto');
    begin
      v_now := now() at time zone v_tz;
    exception when others then
      v_tz := 'America/Toronto';
      v_now := now() at time zone v_tz;
    end;
    v_today := v_now::date;
    v_hour := extract(hour from v_now);
    if v_hour not in (7, 18) then
      continue;
    end if;

    if exists (
      select 1 from notifications
       where user_id = r.id and kind in ('session_reminder', 'session_missed')
         and (created_at at time zone v_tz)::date = v_today
    ) then
      continue;
    end if;

    -- 024: only inside the program's own weeks.
    if v_hour = 7 and program_runs_on(r.started_on, r.weeks, v_today) then
      select x.day into d
        from (
          select e as day from jsonb_array_elements(coalesce(r.days, '[]'::jsonb)) e
           where program_day_on(e, v_today)
             and not exists (select 1 from session_moves m
                              where m.user_id = r.id and m.program_day = e->>'name' and m.from_date = v_today)
          union all
          select e from jsonb_array_elements(coalesce(r.days, '[]'::jsonb)) e
           where exists (select 1 from session_moves m
                          where m.user_id = r.id and m.program_day = e->>'name' and m.to_date = v_today)
        ) x
       where not exists (select 1 from workout_logs l
                          where l.user_id = r.id and l.date = v_today and l.program_day = x.day->>'name')
       limit 1;
      if d is not null then
        insert into notifications (user_id, kind, title, body, data)
        values (r.id, 'session_reminder', 'Training today',
                'Today: ' || coalesce(d->>'name', 'your session'),
                jsonb_build_object('date', v_today::text, 'dayName', d->>'name'));
        sent := sent + 1;
      end if;
    elsif v_hour = 18 and program_runs_on(r.started_on, r.weeks, v_today - 1) then
      select e into d
        from jsonb_array_elements(coalesce(r.days, '[]'::jsonb)) e
       where program_day_on(e, v_today - 1)
         and not exists (select 1 from session_moves m
                          where m.user_id = r.id and m.program_day = e->>'name' and m.from_date = v_today - 1)
         and not exists (select 1 from workout_logs l
                          where l.user_id = r.id and l.program_day = e->>'name' and l.date between v_today - 1 and v_today)
       limit 1;
      if d is not null then
        insert into notifications (user_id, kind, title, body, data)
        values (r.id, 'session_missed', 'Yesterday''s session is still there',
                coalesce(d->>'name', 'Your session') || '. Do it today?',
                jsonb_build_object('date', (v_today - 1)::text, 'dayName', d->>'name'));
        sent := sent + 1;
      end if;
    end if;
    d := null;
  end loop;
  return sent;
end;
$function$;
revoke execute on function public.notify_athlete_reminders() from public, anon, authenticated;

create or replace function public.notify_coach_digests()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  c       record;
  e       record;
  v_tz    text;
  v_now   timestamp;
  v_today date;
  v_hour  int;
  v_list  text;
  v_n     int;
  sent    integer := 0;
begin
  for c in select id, intake from profiles where role = 'coach' loop
    v_tz := coalesce(nullif(c.intake->>'timezone', ''), 'America/Toronto');
    begin
      v_now := now() at time zone v_tz;
    exception when others then
      v_tz := 'America/Toronto';
      v_now := now() at time zone v_tz;
    end;
    v_today := v_now::date;
    v_hour := extract(hour from v_now);

    -- 7 am: who trains today.
    if v_hour = 7 and coalesce(c.intake->'notify'->>'today', 'true') <> 'false'
       and not exists (select 1 from notifications where user_id = c.id and kind = 'coach_today'
                        and (created_at at time zone v_tz)::date = v_today) then
      select count(*), string_agg(t.first || ' (' || t.day_short || ')', ', ' order by t.first)
        into v_n, v_list
        from (
          select coalesce(nullif(split_part(a.name, ' ', 1), ''), 'Client') as first,
                 split_part(client_session_on(a.id, g.days, v_today)->>'name', ' —', 1) as day_short
            from profiles a join programs g on g.id = a.active_program_id
           where a.coach_id = c.id and a.id <> c.id
             and program_runs_on(g.started_on, g.weeks, v_today)
             and client_session_on(a.id, g.days, v_today) is not null
        ) t;
      if v_n > 0 then
        insert into notifications (user_id, kind, title, body, data)
        values (c.id, 'coach_today',
                v_n || case when v_n = 1 then ' client training today' else ' clients training today' end,
                v_list, jsonb_build_object('date', v_today::text, 'count', v_n));
        sent := sent + 1;
      end if;
    end if;

    -- 8 pm: who missed today.
    if v_hour = 20 and coalesce(c.intake->'notify'->>'missed', 'true') <> 'false'
       and not exists (select 1 from notifications where user_id = c.id and kind = 'coach_missed'
                        and (created_at at time zone v_tz)::date = v_today) then
      select count(*), string_agg(t.first || ' (' || t.day_short || ')', ', ' order by t.first)
        into v_n, v_list
        from (
          select coalesce(nullif(split_part(a.name, ' ', 1), ''), 'Client') as first,
                 split_part(s.day->>'name', ' —', 1) as day_short
            from profiles a join programs g on g.id = a.active_program_id
            cross join lateral (select client_session_on(a.id, g.days, v_today) as day) s
           where a.coach_id = c.id and a.id <> c.id and s.day is not null
             and program_runs_on(g.started_on, g.weeks, v_today)
             and not exists (select 1 from workout_logs l
                              where l.user_id = a.id and l.date = v_today and l.program_day = s.day->>'name')
        ) t;
      if v_n > 0 then
        insert into notifications (user_id, kind, title, body, data)
        values (c.id, 'coach_missed',
                v_n || case when v_n = 1 then ' client missed today' else ' clients missed today' end,
                v_list, jsonb_build_object('date', v_today::text, 'count', v_n));
        sent := sent + 1;
      end if;
    end if;

    -- Monday 9 am: who has gone quiet for a week. Nothing when nobody has.
    if v_hour = 9 and extract(isodow from v_today) = 1
       and coalesce(c.intake->'notify'->>'checkin', 'true') <> 'false'
       and not exists (select 1 from notifications where user_id = c.id and kind = 'coach_checkin'
                        and (created_at at time zone v_tz)::date = v_today) then
      select count(*), string_agg(coalesce(nullif(split_part(a.name, ' ', 1), ''), 'Client'), ', ' order by a.name)
        into v_n, v_list
        from profiles a
        join programs g on g.id = a.active_program_id
       where a.coach_id = c.id and a.id <> c.id
         and program_runs_on(g.started_on, g.weeks, v_today)
         and g.started_on <= v_today - 7
         and not exists (select 1 from workout_logs l where l.user_id = a.id and l.date > v_today - 7);
      if v_n > 0 then
        insert into notifications (user_id, kind, title, body, data)
        values (c.id, 'coach_checkin', 'Check in on your clients',
                v_list || case when v_n = 1 then ' hasn''t' else ' haven''t' end || ' trained in a week. A quick message goes a long way.',
                jsonb_build_object('date', v_today::text, 'count', v_n));
        sent := sent + 1;
      end if;
    end if;

    -- 9 am: a client's program ends in a week (024). Once per program.
    if v_hour = 9 and coalesce(c.intake->'notify'->>'ending', 'true') <> 'false' then
      for e in
        select a.id, coalesce(nullif(split_part(a.name, ' ', 1), ''), 'Your client') as first, g.id as program_id,
               (g.started_on + g.weeks * 7 - 1) as last_day
          from profiles a join programs g on g.id = a.active_program_id
         where a.coach_id = c.id and a.id <> c.id
           and g.started_on is not null and coalesce(g.weeks, 0) >= 1
           and (g.started_on + g.weeks * 7 - 1) = v_today + 7
           and not exists (select 1 from notifications n where n.user_id = c.id and n.kind = 'program_ending'
                            and n.data->>'programId' = g.id::text)
      loop
        insert into notifications (user_id, actor_id, kind, title, body, data)
        values (c.id, e.id, 'program_ending',
                e.first || '''s program ends in 7 days',
                'Its last week ends ' || to_char(e.last_day, 'FMDay, FMMonth FMDD') || '. Time to build what comes next.',
                jsonb_build_object('athleteId', e.id, 'programId', e.program_id, 'lastDay', e.last_day::text));
        sent := sent + 1;
      end loop;
    end if;
  end loop;
  return sent;
end;
$$;
revoke execute on function public.notify_coach_digests() from public, anon, authenticated;
