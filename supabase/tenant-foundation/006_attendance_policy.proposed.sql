-- PROPOSAL ONLY: company-scoped attendance policies and schedules.
-- Apply only after 001_tenant_core in disposable PostgreSQL.
-- No live C GROUP tables, schedules, or attendance rows are changed.

begin;

create table public.company_attendance_policies (
  company_id uuid primary key references public.companies(id) on delete restrict,
  office_latitude numeric(9,6) not null,
  office_longitude numeric(9,6) not null,
  office_radius_m integer not null default 70
    check (office_radius_m between 10 and 5000),
  max_gps_accuracy_m integer not null default 100
    check (max_gps_accuracy_m between 1 and 1000),
  allow_offsite_check_in boolean not null default false,
  require_location_for_check_in boolean not null default true,
  updated_at timestamptz not null default now(),
  check (office_latitude between -90 and 90),
  check (office_longitude between -180 and 180)
);

-- Weekday is ISO-like PostgreSQL DOW: 0=Sunday ... 6=Saturday.
-- A schedule belongs to a company membership, never to a global employee code.
create table public.membership_work_schedules (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  membership_id uuid not null,
  weekday smallint not null check (weekday between 0 and 6),
  is_workday boolean not null default true,
  start_time time,
  end_time time,
  grace_minutes integer not null default 15
    check (grace_minutes between 0 and 360),
  break_minutes integer not null default 60
    check (break_minutes between 0 and 480),
  valid_from date not null default current_date,
  valid_until date,
  created_at timestamptz not null default now(),
  foreign key (company_id, membership_id)
    references public.company_memberships(company_id, id) on delete restrict,
  unique (company_id, membership_id, weekday, valid_from),
  check (valid_until is null or valid_until >= valid_from),
  check (
    (is_workday and start_time is not null and end_time is not null)
    or (not is_workday and start_time is null and end_time is null)
  )
);

create index membership_work_schedules_lookup_idx
  on public.membership_work_schedules(company_id, membership_id, weekday, valid_from desc);

create table public.membership_schedule_exceptions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  membership_id uuid not null,
  work_date date not null,
  exception_type text not null check (exception_type in ('day_off','schedule_override')),
  start_time time,
  end_time time,
  note text check (note is null or length(note) <= 1000),
  created_at timestamptz not null default now(),
  foreign key (company_id, membership_id)
    references public.company_memberships(company_id, id) on delete restrict,
  unique (company_id, membership_id, work_date),
  check (
    (exception_type = 'day_off' and start_time is null and end_time is null)
    or (exception_type = 'schedule_override' and start_time is not null and end_time is not null)
  )
);

create index membership_schedule_exceptions_date_idx
  on public.membership_schedule_exceptions(company_id, work_date, membership_id);

-- One attendance record per company membership and local work date.
-- Timestamps are stored as timestamptz; work_date is derived using the company's timezone.
create table public.company_attendance_records (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  membership_id uuid not null,
  work_date date not null,
  check_in_at timestamptz,
  check_out_at timestamptz,
  check_in_mode text check (check_in_mode in ('office','offsite')),
  check_in_latitude numeric(9,6),
  check_in_longitude numeric(9,6),
  check_in_accuracy_m numeric(9,2),
  check_out_latitude numeric(9,6),
  check_out_longitude numeric(9,6),
  check_out_accuracy_m numeric(9,2),
  status text not null default 'present'
    check (status in ('present','late','absent','leave','day_off','incomplete')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (company_id, membership_id)
    references public.company_memberships(company_id, id) on delete restrict,
  unique (company_id, membership_id, work_date),
  unique (company_id, id),
  check (check_out_at is null or check_in_at is not null),
  check (check_out_at is null or check_out_at >= check_in_at),
  check (check_in_latitude is null or check_in_latitude between -90 and 90),
  check (check_in_longitude is null or check_in_longitude between -180 and 180),
  check (check_out_latitude is null or check_out_latitude between -90 and 90),
  check (check_out_longitude is null or check_out_longitude between -180 and 180)
);

create index company_attendance_records_member_date_idx
  on public.company_attendance_records(company_id, membership_id, work_date desc);
create index company_attendance_records_company_date_idx
  on public.company_attendance_records(company_id, work_date desc);

create table public.company_attendance_breaks (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  attendance_id uuid not null,
  started_at timestamptz not null,
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (company_id, attendance_id)
    references public.company_attendance_records(company_id, id) on delete restrict,
  check (ended_at is null or ended_at >= started_at)
);

create index company_attendance_breaks_attendance_idx
  on public.company_attendance_breaks(company_id, attendance_id, started_at);

alter table public.company_attendance_policies enable row level security;
alter table public.membership_work_schedules enable row level security;
alter table public.membership_schedule_exceptions enable row level security;
alter table public.company_attendance_records enable row level security;
alter table public.company_attendance_breaks enable row level security;

create policy attendance_policy_read on public.company_attendance_policies
for select to authenticated
using (
  private.has_company_permission(company_id, 'attendance.read')
  or private.has_company_permission(company_id, 'attendance.manage')
);

create policy membership_schedule_read on public.membership_work_schedules
for select to authenticated
using (
  exists (
    select 1 from public.company_memberships m
    where m.company_id = membership_work_schedules.company_id
      and m.id = membership_work_schedules.membership_id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
  )
  or private.has_company_permission(company_id, 'attendance.read')
  or private.has_company_permission(company_id, 'attendance.manage')
);

create policy membership_schedule_exception_read on public.membership_schedule_exceptions
for select to authenticated
using (
  exists (
    select 1 from public.company_memberships m
    where m.company_id = membership_schedule_exceptions.company_id
      and m.id = membership_schedule_exceptions.membership_id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
  )
  or private.has_company_permission(company_id, 'attendance.read')
  or private.has_company_permission(company_id, 'attendance.manage')
);

create policy attendance_record_read on public.company_attendance_records
for select to authenticated
using (
  exists (
    select 1 from public.company_memberships m
    where m.company_id = company_attendance_records.company_id
      and m.id = company_attendance_records.membership_id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
  )
  or private.has_company_permission(company_id, 'attendance.read')
);

create policy attendance_break_read on public.company_attendance_breaks
for select to authenticated
using (
  exists (
    select 1
    from public.company_attendance_records a
    join public.company_memberships m
      on m.company_id = a.company_id and m.id = a.membership_id
    where a.company_id = company_attendance_breaks.company_id
      and a.id = company_attendance_breaks.attendance_id
      and m.user_id = (select auth.uid())
      and m.status = 'active'
  )
  or exists (
    select 1
    from public.company_attendance_records a
    where a.company_id = company_attendance_breaks.company_id
      and a.id = company_attendance_breaks.attendance_id
      and (
        private.has_company_permission(a.company_id, 'attendance.read')
        or private.has_company_permission(a.company_id, 'attendance.manage')
      )
  )
);

grant select on public.company_attendance_policies,
  public.membership_work_schedules,
  public.membership_schedule_exceptions,
  public.company_attendance_records,
  public.company_attendance_breaks
to authenticated;

-- No direct client writes. A subsequent RPC/Edge Function must validate
-- active membership, company timezone, current schedule, GPS accuracy/radius,
-- offsite permission, leave/day-off, and attendance state transitions atomically.

commit;
