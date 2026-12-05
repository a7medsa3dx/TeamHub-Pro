-- PROPOSAL ONLY: atomic server-side attendance state transitions.
-- Apply after 006_attendance_policy.proposed.sql in disposable PostgreSQL only.
-- This does not replace or deploy the legacy employee-attendance Edge Function.

begin;

alter table public.company_attendance_policies
  add column timezone_name text not null default 'UTC'
    check (length(timezone_name) between 1 and 64);

alter table public.membership_schedule_exceptions
  drop constraint membership_schedule_exceptions_exception_type_check,
  add constraint membership_schedule_exceptions_exception_type_check
    check (exception_type in ('day_off','leave_day','schedule_override'));

create or replace function public.perform_company_attendance_action(
  p_company_id uuid,
  p_action text,
  p_latitude numeric default null,
  p_longitude numeric default null,
  p_accuracy_m numeric default null
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_membership_id uuid;
  v_timezone text;
  v_local_now timestamp;
  v_local_date date;
  v_work_date date;
  v_local_time time;
  v_policy public.company_attendance_policies%rowtype;
  v_schedule public.membership_work_schedules%rowtype;
  v_exception public.membership_schedule_exceptions%rowtype;
  v_attendance public.company_attendance_records%rowtype;
  v_distance_m numeric;
  v_status text;
  v_break_id uuid;
begin
  if v_user_id is null then
    raise exception using errcode = '28000', message = 'Authentication is required';
  end if;
  if p_action is null or p_action not in ('check_in','offsite_check_in','check_out','break_start','break_end') then
    raise exception using errcode = '22023', message = 'Unsupported attendance action';
  end if;

  select m.id into v_membership_id
  from public.company_memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = p_company_id
    and m.user_id = v_user_id
    and m.status = 'active'
    and c.status = 'active'
  for share of m;
  if not found then
    raise exception using errcode = '42501', message = 'An active membership in this company is required';
  end if;

  select * into v_policy
  from public.company_attendance_policies
  where company_id = p_company_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'Company attendance policy is not configured';
  end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = v_policy.timezone_name) then
    raise exception using errcode = '22023', message = 'Company timezone is not a recognized IANA timezone';
  end if;

  v_local_now := now() at time zone v_policy.timezone_name;
  v_local_date := v_local_now::date;
  v_local_time := v_local_now::time;
  v_work_date := v_local_date;

  -- After-midnight punches on an overnight shift belong to the prior work date.
  select s.* into v_schedule
  from public.membership_work_schedules s
  where s.company_id = p_company_id
    and s.membership_id = v_membership_id
    and s.weekday = extract(dow from (v_local_date - 1))::smallint
    and s.valid_from <= (v_local_date - 1)
    and (s.valid_until is null or s.valid_until >= (v_local_date - 1))
    and s.is_workday
    and s.end_time < s.start_time
    and v_local_time <= s.end_time
  order by s.valid_from desc
  limit 1;
  if found then
    v_work_date := v_local_date - 1;
  else
    select s.* into v_schedule
    from public.membership_work_schedules s
    where s.company_id = p_company_id
      and s.membership_id = v_membership_id
      and s.weekday = extract(dow from v_work_date)::smallint
      and s.valid_from <= v_work_date
      and (s.valid_until is null or s.valid_until >= v_work_date)
    order by s.valid_from desc
    limit 1;
  end if;

  if not found or not v_schedule.is_workday then
    raise exception using errcode = '22023', message = 'No work schedule exists for this date';
  end if;

  select e.* into v_exception
  from public.membership_schedule_exceptions e
  where e.company_id = p_company_id
    and e.membership_id = v_membership_id
    and e.work_date = v_work_date;

  if found and v_exception.exception_type in ('day_off','leave_day') then
    raise exception using errcode = '22023', message =
      case when v_exception.exception_type = 'leave_day'
        then 'Attendance is blocked by approved leave'
        else 'Attendance is blocked by a scheduled day off' end;
  elsif found and v_exception.exception_type = 'schedule_override' then
    v_schedule.start_time := v_exception.start_time;
    v_schedule.end_time := v_exception.end_time;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_company_id::text || ':' || v_membership_id::text || ':' || v_work_date::text, 0)
  );

  if p_action in ('check_in','offsite_check_in') then
    if p_latitude is null or p_longitude is null or p_accuracy_m is null
       or p_latitude not between -90 and 90
       or p_longitude not between -180 and 180
       or p_accuracy_m < 0 then
      raise exception using errcode = '22023', message = 'Valid GPS coordinates and accuracy are required';
    end if;
    if p_accuracy_m > v_policy.max_gps_accuracy_m then
      raise exception using errcode = '22023', message = 'GPS accuracy is too low';
    end if;

    if p_action = 'offsite_check_in' then
      if not v_policy.allow_offsite_check_in
         or not private.has_company_permission(p_company_id, 'attendance.offsite') then
        raise exception using errcode = '42501', message = 'Offsite check-in is not permitted for this membership';
      end if;
    else
      v_distance_m := 6371000 * 2 * asin(sqrt(
        power(sin(radians(p_latitude - v_policy.office_latitude) / 2), 2)
        + cos(radians(v_policy.office_latitude)) * cos(radians(p_latitude))
        * power(sin(radians(p_longitude - v_policy.office_longitude) / 2), 2)
      ));
      if v_distance_m > v_policy.office_radius_m then
        raise exception using errcode = '22023', message = 'You are outside the permitted office radius';
      end if;
    end if;

    if exists (
      select 1 from public.company_attendance_records a
      where a.company_id = p_company_id
        and a.membership_id = v_membership_id
        and a.work_date = v_work_date
    ) then
      raise exception using errcode = '23505', message = 'Attendance has already been checked in for this work date';
    end if;

    v_status := case
      when v_local_time > v_schedule.start_time + make_interval(mins => v_schedule.grace_minutes)
        then 'late'
      else 'present'
    end;
    insert into public.company_attendance_records(
      company_id, membership_id, work_date, check_in_at, check_in_mode,
      check_in_latitude, check_in_longitude, check_in_accuracy_m, status
    ) values (
      p_company_id, v_membership_id, v_work_date, now(),
      case when p_action = 'offsite_check_in' then 'offsite' else 'office' end,
      p_latitude, p_longitude, p_accuracy_m, v_status
    ) returning * into v_attendance;

    return jsonb_build_object(
      'ok', true, 'action', p_action, 'attendance_id', v_attendance.id,
      'work_date', v_work_date, 'status', v_attendance.status,
      'check_in_at', v_attendance.check_in_at, 'distance_m', v_distance_m
    );
  end if;

  select * into v_attendance
  from public.company_attendance_records a
  where a.company_id = p_company_id
    and a.membership_id = v_membership_id
    and a.work_date = v_work_date
  for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'No attendance check-in exists for this work date';
  end if;

  if p_action = 'check_out' then
    if v_attendance.check_out_at is not null then
      raise exception using errcode = '22023', message = 'Attendance is already checked out';
    end if;
    if exists (
      select 1 from public.company_attendance_breaks b
      where b.company_id = p_company_id
        and b.attendance_id = v_attendance.id
        and b.ended_at is null
    ) then
      raise exception using errcode = '22023', message = 'End the active break before checking out';
    end if;
    update public.company_attendance_records
    set check_out_at = now(),
        check_out_latitude = p_latitude,
        check_out_longitude = p_longitude,
        check_out_accuracy_m = p_accuracy_m,
        updated_at = now()
    where id = v_attendance.id
    returning * into v_attendance;
  elsif p_action = 'break_start' then
    if v_attendance.check_out_at is not null then
      raise exception using errcode = '22023', message = 'Cannot start a break after check-out';
    end if;
    if exists (
      select 1 from public.company_attendance_breaks b
      where b.company_id = p_company_id
        and b.attendance_id = v_attendance.id
        and b.ended_at is null
    ) then
      raise exception using errcode = '23505', message = 'A break is already active';
    end if;
    insert into public.company_attendance_breaks(company_id, attendance_id, started_at)
    values (p_company_id, v_attendance.id, now())
    returning id into v_break_id;
  elsif p_action = 'break_end' then
    update public.company_attendance_breaks
    set ended_at = now()
    where company_id = p_company_id
      and attendance_id = v_attendance.id
      and ended_at is null
    returning id into v_break_id;
    if not found then
      raise exception using errcode = '22023', message = 'There is no active break to end';
    end if;
  end if;

  return jsonb_build_object(
    'ok', true, 'action', p_action, 'attendance_id', v_attendance.id,
    'work_date', v_work_date, 'status', v_attendance.status,
    'check_in_at', v_attendance.check_in_at, 'check_out_at', v_attendance.check_out_at,
    'break_id', v_break_id
  );
end;
$$;

revoke all on function public.perform_company_attendance_action(uuid, text, numeric, numeric, numeric)
  from public, anon;
grant execute on function public.perform_company_attendance_action(uuid, text, numeric, numeric, numeric)
  to authenticated;

commit;
);

alter table public.membership_schedule_exceptions
  drop constraint membership_schedule_exceptions_exception_type_check,
  add constraint membership_schedule_exceptions_exception_type_check
    check (exception_type in ('day_off','leave_day','schedule_override'));

create or replace function public.perform_company_attendance_action(
  p_company_id uuid,
  p_action text,
  p_latitude numeric default null,
  p_longitude numeric default null,
  p_accuracy_m numeric default null
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_membership_id uuid;
  v_timezone text;
  v_local_now timestamp;
  v_local_date date;
  v_work_date date;
  v_local_time time;
  v_policy public.company_attendance_policies%rowtype;
  v_schedule public.membership_work_schedules%rowtype;
  v_exception public.membership_schedule_exceptions%rowtype;
  v_attendance public.company_attendance_records%rowtype;
  v_distance_m numeric;
  v_status text;
  v_break_id uuid;
begin
  if v_user_id is null then
    raise exception using errcode = '28000', message = 'Authentication is required';
  end if;
  if p_action is null or p_action not in ('check_in','offsite_check_in','check_out','break_start','break_end') then
    raise exception using errcode = '22023', message = 'Unsupported attendance action';
  end if;

  select m.id into v_membership_id
  from public.company_memberships m
  join public.companies c on c.id = m.company_id
  where m.company_id = p_company_id
    and m.user_id = v_user_id
    and m.status = 'active'
    and c.status = 'active'
  for share of m;
  if not found then
    raise exception using errcode = '42501', message = 'An active membership in this company is required';
  end if;

  select * into v_policy
  from public.company_attendance_policies
  where company_id = p_company_id;
  if not found then
    raise exception using errcode = 'P0002', message = 'Company attendance policy is not configured';
  end if;

  v_local_now := now() at time zone v_policy.timezone_name;
  v_local_date := v_local_now::date;
  v_local_time := v_local_now::time;
  v_work_date := v_local_date;

  -- After-midnight punches on an overnight shift belong to the prior work date.
  select s.* into v_schedule
  from public.membership_work_schedules s
  where s.company_id = p_company_id
    and s.membership_id = v_membership_id
    and s.weekday = extract(dow from (v_local_date - 1))::smallint
    and s.valid_from <= (v_local_date - 1)
    and (s.valid_until is null or s.valid_until >= (v_local_date - 1))
    and s.is_workday
    and s.end_time < s.start_time
    and v_local_time <= s.end_time
  order by s.valid_from desc
  limit 1;
  if found then
    v_work_date := v_local_date - 1;
  else
    select s.* into v_schedule
    from public.membership_work_schedules s
    where s.company_id = p_company_id
      and s.membership_id = v_membership_id
      and s.weekday = extract(dow from v_work_date)::smallint
      and s.valid_from <= v_work_date
      and (s.valid_until is null or s.valid_until >= v_work_date)
    order by s.valid_from desc
    limit 1;
  end if;

  if not found or not v_schedule.is_workday then
    raise exception using errcode = '22023', message = 'No work schedule exists for this date';
  end if;

  select e.* into v_exception
  from public.membership_schedule_exceptions e
  where e.company_id = p_company_id
    and e.membership_id = v_membership_id
    and e.work_date = v_work_date;

  if found and v_exception.exception_type in ('day_off','leave_day') then
    raise exception using errcode = '22023', message =
      case when v_exception.exception_type = 'leave_day'
        then 'Attendance is blocked by approved leave'
        else 'Attendance is blocked by a scheduled day off' end;
  elsif found and v_exception.exception_type = 'schedule_override' then
    v_schedule.start_time := v_exception.start_time;
    v_schedule.end_time := v_exception.end_time;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_company_id::text || ':' || v_membership_id::text || ':' || v_work_date::text, 0)
  );

  if p_action in ('check_in','offsite_check_in') then
    if p_latitude is null or p_longitude is null or p_accuracy_m is null
       or p_latitude not between -90 and 90
       or p_longitude not between -180 and 180
       or p_accuracy_m < 0 then
      raise exception using errcode = '22023', message = 'Valid GPS coordinates and accuracy are required';
    end if;
    if p_accuracy_m > v_policy.max_gps_accuracy_m then
      raise exception using errcode = '22023', message = 'GPS accuracy is too low';
    end if;

    if p_action = 'offsite_check_in' then
      if not v_policy.allow_offsite_check_in
         or not private.has_company_permission(p_company_id, 'attendance.offsite') then
        raise exception using errcode = '42501', message = 'Offsite check-in is not permitted for this membership';
      end if;
    else
      v_distance_m := 6371000 * 2 * asin(sqrt(
        power(sin(radians(p_latitude - v_policy.office_latitude) / 2), 2)
        + cos(radians(v_policy.office_latitude)) * cos(radians(p_latitude))
        * power(sin(radians(p_longitude - v_policy.office_longitude) / 2), 2)
      ));
      if v_distance_m > v_policy.office_radius_m then
        raise exception using errcode = '22023', message = 'You are outside the permitted office radius';
      end if;
    end if;

    if exists (
      select 1 from public.company_attendance_records a
      where a.company_id = p_company_id
        and a.membership_id = v_membership_id
        and a.work_date = v_work_date
    ) then
      raise exception using errcode = '23505', message = 'Attendance has already been checked in for this work date';
    end if;

    v_status := case
      when v_local_time > v_schedule.start_time + make_interval(mins => v_schedule.grace_minutes)
        then 'late'
      else 'present'
    end;
    insert into public.company_attendance_records(
      company_id, membership_id, work_date, check_in_at, check_in_mode,
      check_in_latitude, check_in_longitude, check_in_accuracy_m, status
    ) values (
      p_company_id, v_membership_id, v_work_date, now(),
      case when p_action = 'offsite_check_in' then 'offsite' else 'office' end,
      p_latitude, p_longitude, p_accuracy_m, v_status
    ) returning * into v_attendance;

    return jsonb_build_object(
      'ok', true, 'action', p_action, 'attendance_id', v_attendance.id,
      'work_date', v_work_date, 'status', v_attendance.status,
      'check_in_at', v_attendance.check_in_at, 'distance_m', v_distance_m
    );
  end if;

  select * into v_attendance
  from public.company_attendance_records a
  where a.company_id = p_company_id
    and a.membership_id = v_membership_id
    and a.work_date = v_work_date
  for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'No attendance check-in exists for this work date';
  end if;

  if p_action = 'check_out' then
    if v_attendance.check_out_at is not null then
      raise exception using errcode = '22023', message = 'Attendance is already checked out';
    end if;
    if exists (
      select 1 from public.company_attendance_breaks b
      where b.company_id = p_company_id
        and b.attendance_id = v_attendance.id
        and b.ended_at is null
    ) then
      raise exception using errcode = '22023', message = 'End the active break before checking out';
    end if;
    update public.company_attendance_records
    set check_out_at = now(),
        check_out_latitude = p_latitude,
        check_out_longitude = p_longitude,
        check_out_accuracy_m = p_accuracy_m,
        updated_at = now()
    where id = v_attendance.id
    returning * into v_attendance;
  elsif p_action = 'break_start' then
    if v_attendance.check_out_at is not null then
      raise exception using errcode = '22023', message = 'Cannot start a break after check-out';
    end if;
    if exists (
      select 1 from public.company_attendance_breaks b
      where b.company_id = p_company_id
        and b.attendance_id = v_attendance.id
        and b.ended_at is null
    ) then
      raise exception using errcode = '23505', message = 'A break is already active';
    end if;
    insert into public.company_attendance_breaks(company_id, attendance_id, started_at)
    values (p_company_id, v_attendance.id, now())
    returning id into v_break_id;
  elsif p_action = 'break_end' then
    update public.company_attendance_breaks
    set ended_at = now()
    where company_id = p_company_id
      and attendance_id = v_attendance.id
      and ended_at is null
    returning id into v_break_id;
    if not found then
      raise exception using errcode = '22023', message = 'There is no active break to end';
    end if;
  end if;

  return jsonb_build_object(
    'ok', true, 'action', p_action, 'attendance_id', v_attendance.id,
    'work_date', v_work_date, 'status', v_attendance.status,
    'check_in_at', v_attendance.check_in_at, 'check_out_at', v_attendance.check_out_at,
    'break_id', v_break_id
  );
end;
$$;

revoke all on function public.perform_company_attendance_action(uuid, text, numeric, numeric, numeric)
  from public, anon;
grant execute on function public.perform_company_attendance_action(uuid, text, numeric, numeric, numeric)
  to authenticated;

commit;
