-- PROPOSAL ONLY: do not apply to live Supabase without separate explicit approval.
-- Stage 4: opt-in professional profiles, user blocks and server-enforced global search.
-- Professional profile fields are separate from internal employee/company records.
-- Company and job title are disclosed only for one explicitly selected public company
-- where the person still has an active membership.

begin;

-- pg_trgm may already be installed in either public or extensions in an existing project.
set local search_path = public, extensions;
create extension if not exists pg_trgm with schema extensions;

create table if not exists public.professional_profiles (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  headline text check (headline is null or length(headline) <= 160),
  bio text check (bio is null or length(bio) <= 2000),
  country text check (country is null or length(country) <= 80),
  department text check (department is null or length(department) <= 80),
  avatar_url text check (avatar_url is null or avatar_url ~* '^https://'),
  cover_url text check (cover_url is null or cover_url ~* '^https://'),
  public_company_id uuid references public.companies(id) on delete set null,
  discoverable boolean not null default false,
  show_company boolean not null default false,
  show_job_title boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

create index if not exists user_blocks_blocked_idx on public.user_blocks (blocked_id);
create index if not exists professional_profiles_discoverable_idx
  on public.professional_profiles (profile_id) where discoverable;
create index if not exists profiles_full_name_trgm_idx
  on public.profiles using gin (lower(full_name) gin_trgm_ops);
create index if not exists profiles_username_trgm_idx
  on public.profiles using gin (lower(username) extensions.gin_trgm_ops);

alter table public.professional_profiles enable row level security;
alter table public.user_blocks enable row level security;

create policy professional_profiles_select_own on public.professional_profiles
  for select to authenticated using (profile_id = (select auth.uid()));
create policy professional_profiles_insert_own on public.professional_profiles
  for insert to authenticated with check (profile_id = (select auth.uid()));
create policy professional_profiles_update_own on public.professional_profiles
  for update to authenticated
  using (profile_id = (select auth.uid()))
  with check (profile_id = (select auth.uid()));
create policy professional_profiles_delete_own on public.professional_profiles
  for delete to authenticated using (profile_id = (select auth.uid()));

create policy user_blocks_select_own on public.user_blocks
  for select to authenticated using (blocker_id = (select auth.uid()));
create policy user_blocks_insert_own on public.user_blocks
  for insert to authenticated with check (
    blocker_id = (select auth.uid()) and blocked_id <> (select auth.uid())
  );
create policy user_blocks_delete_own on public.user_blocks
  for delete to authenticated using (blocker_id = (select auth.uid()));

revoke all on public.professional_profiles, public.user_blocks from anon, authenticated, public;
grant select, insert, delete on public.user_blocks to authenticated;
grant select, insert, delete on public.professional_profiles to authenticated;
grant update (
  headline, bio, country, department, avatar_url, cover_url, public_company_id,
  discoverable, show_company, show_job_title, updated_at
) on public.professional_profiles to authenticated;

create or replace function public.search_professionals(
  p_query text,
  p_limit integer default 20,
  p_offset integer default 0
)
returns table (
  profile_id uuid,
  full_name text,
  username text,
  headline text,
  bio text,
  country text,
  department text,
  avatar_url text,
  cover_url text,
  job_title text,
  company_name text,
  company_verified boolean
)
language sql
stable
security definer
set search_path = ''
set row_security = off
as $$
  with q as (
    select replace(replace(replace(lower(btrim(coalesce(p_query, ''))), E'\\', E'\\\\'), '%', E'\\%'), '_', E'\\_') as s
  )
  select
    p.id,
    p.full_name,
    p.username,
    pp.headline,
    pp.bio,
    pp.country,
    pp.department,
    pp.avatar_url,
    pp.cover_url,
    case when pp.show_job_title and co.company_id is not null then co.job_title end,
    case when pp.show_company then co.display_name end,
    case when pp.show_company then co.verified end
  from public.professional_profiles pp
  join public.profiles p on p.id = pp.profile_id
  left join lateral (
    select m.company_id, m.job_title, c.display_name, c.verified
    from public.company_memberships m
    join public.companies c on c.id = m.company_id
    where pp.show_company
      and pp.public_company_id is not null
      and m.company_id = pp.public_company_id
      and m.profile_id = p.id
      and m.status = 'active'
      and c.status = 'active'
      and c.visibility = 'public'
    limit 1
  ) co on true
  cross join q
  where (select auth.uid()) is not null
    and length(q.s) >= 3
    and pp.discoverable
    and p.active is true
    and p.id <> (select auth.uid())
    and (lower(p.full_name) like '%' || q.s || '%' escape E'\\'
         or lower(p.username) like '%' || q.s || '%' escape E'\\')
    and not exists (
      select 1 from public.user_blocks b
      where (b.blocker_id = p.id and b.blocked_id = (select auth.uid()))
         or (b.blocker_id = (select auth.uid()) and b.blocked_id = p.id)
    )
  order by
    (lower(p.username) = q.s) desc,
    (lower(p.username) like q.s || '%' escape E'\\') desc,
    (lower(p.full_name) like q.s || '%' escape E'\\') desc,
    p.full_name
  limit least(greatest(coalesce(p_limit, 20), 1), 50)
  offset greatest(coalesce(p_offset, 0), 0)
$$;

create or replace function public.list_my_professional_blocks()
returns table (blocked_id uuid, full_name text, username text)
language sql
stable
security definer
set search_path = ''
set row_security = off
as $$
  select b.blocked_id, p.full_name, p.username
  from public.user_blocks b
  join public.profiles p on p.id = b.blocked_id
  where b.blocker_id = (select auth.uid())
  order by p.full_name
$$;

revoke all on function public.search_professionals(text, integer, integer) from public, anon;
grant execute on function public.search_professionals(text, integer, integer) to authenticated;
revoke all on function public.list_my_professional_blocks() from public, anon;
grant execute on function public.list_my_professional_blocks() to authenticated;

commit;
