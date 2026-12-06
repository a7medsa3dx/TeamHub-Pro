-- PROPOSAL ONLY: do not apply to live Supabase without separate explicit approval.
-- Stage 5: social feed (posts, audience, media rows, reactions, comments/replies,
-- saves, shares) with database-enforced visibility. Purely additive. Depends on
-- stage 4 (professional_profiles, user_blocks).
--
-- Visibility rules, enforced in RLS via public.can_view_post() and NOT in the UI:
--   private : author only
--   custom  : author + people listed in social_post_audience
--   public  : any signed-in, active user, if the AUTHOR opted in to discovery
-- Reactions, comments, replies, saves and media follow the post's visibility.
-- Blocks hide content in both directions. Soft-deleted posts are invisible.
-- No company-internal data is stored here; posts never reference a company.

begin;

create table if not exists public.social_posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null default 'text'
    check (kind in ('text','achievement','work_update','company_news','job')),
  body text not null check (length(btrim(body)) between 1 and 5000),
  visibility text not null default 'private'
    check (visibility in ('public','private','custom')),
  shared_post_id uuid references public.social_posts(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.social_post_audience (
  post_id uuid not null references public.social_posts(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, profile_id)
);

create table if not exists public.social_post_media (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.social_posts(id) on delete cascade,
  storage_path text not null check (length(storage_path) between 1 and 300 and storage_path !~ '\.\.'),
  mime_type text not null check (mime_type in ('image/jpeg','image/png','image/webp','application/pdf')),
  size_bytes bigint not null check (size_bytes between 1 and 10485760),
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.social_post_reactions (
  post_id uuid not null references public.social_posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  reaction text not null check (reaction in ('like','love','celebrate','insightful')),
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists public.social_post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.social_posts(id) on delete cascade,
  parent_id uuid references public.social_post_comments(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.social_post_saves (
  post_id uuid not null references public.social_posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create index if not exists social_posts_author_created_idx on public.social_posts (author_id, created_at desc) where deleted_at is null;
create index if not exists social_posts_public_created_idx on public.social_posts (created_at desc, id desc) where visibility = 'public' and deleted_at is null;
create index if not exists social_post_audience_profile_idx on public.social_post_audience (profile_id, post_id);
create index if not exists social_post_media_post_idx on public.social_post_media (post_id, sort_order);
create index if not exists social_post_reactions_post_idx on public.social_post_reactions (post_id);
create index if not exists social_post_comments_post_idx on public.social_post_comments (post_id, created_at);
create index if not exists social_post_comments_parent_idx on public.social_post_comments (parent_id);
create index if not exists social_post_saves_user_idx on public.social_post_saves (user_id, created_at desc);

-- ---------------------------------------------------------------- helpers
create or replace function public.is_active_viewer()
returns boolean language sql stable security definer set search_path = '' set row_security = off as $$
  select exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.active is true)
$$;

create or replace function public.is_post_author(p_post uuid)
returns boolean language sql stable security definer set search_path = '' set row_security = off as $$
  select exists (select 1 from public.social_posts s where s.id = p_post and s.author_id = (select auth.uid()))
$$;

create or replace function public.can_view_post(p_post uuid)
returns boolean language sql stable security definer set search_path = '' set row_security = off as $$
  select public.is_active_viewer() and exists (
    select 1
    from public.social_posts s
    where s.id = p_post
      and s.deleted_at is null
      and (
        s.author_id = (select auth.uid())
        or (
          not exists (
            select 1 from public.user_blocks b
            where (b.blocker_id = s.author_id and b.blocked_id = (select auth.uid()))
               or (b.blocker_id = (select auth.uid()) and b.blocked_id = s.author_id)
          )
          and (
            (s.visibility = 'custom' and exists (
               select 1 from public.social_post_audience a
               where a.post_id = s.id and a.profile_id = (select auth.uid())))
            or (s.visibility = 'public'
                and exists (select 1 from public.profiles ap where ap.id = s.author_id and ap.active is true)
                and exists (select 1 from public.professional_profiles pp where pp.profile_id = s.author_id and pp.discoverable))
          )
        )
      )
  )
$$;

create or replace function public.comment_matches_post(p_post uuid, p_parent uuid)
returns boolean language sql stable security definer set search_path = '' set row_security = off as $$
  select p_parent is null or exists (
    select 1 from public.social_post_comments c
    where c.id = p_parent and c.post_id = p_post and c.parent_id is null and c.deleted_at is null)
$$;

revoke all on function public.is_active_viewer(), public.is_post_author(uuid), public.can_view_post(uuid),
  public.comment_matches_post(uuid, uuid) from public, anon;
grant execute on function public.is_active_viewer(), public.is_post_author(uuid), public.can_view_post(uuid),
  public.comment_matches_post(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------- abuse limits
create or replace function public.enforce_social_rate_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_count integer; v_limit integer;
begin
  if tg_table_name = 'social_posts' then
    select count(*) into v_count from public.social_posts where author_id = new.author_id and created_at > now() - interval '1 hour';
    v_limit := 20;
  else
    select count(*) into v_count from public.social_post_comments where author_id = new.author_id and created_at > now() - interval '1 hour';
    v_limit := 60;
  end if;
  if v_count >= v_limit then
    raise exception 'Rate limit reached. Please try again later.' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.enforce_social_rate_limit() from public, anon, authenticated;
drop trigger if exists social_posts_rate_limit on public.social_posts;
create trigger social_posts_rate_limit before insert on public.social_posts for each row execute function public.enforce_social_rate_limit();
drop trigger if exists social_comments_rate_limit on public.social_post_comments;
create trigger social_comments_rate_limit before insert on public.social_post_comments for each row execute function public.enforce_social_rate_limit();

-- ---------------------------------------------------------------- RLS
alter table public.social_posts enable row level security;
alter table public.social_post_audience enable row level security;
alter table public.social_post_media enable row level security;
alter table public.social_post_reactions enable row level security;
alter table public.social_post_comments enable row level security;
alter table public.social_post_saves enable row level security;

create policy social_posts_select on public.social_posts for select to authenticated
  using (public.can_view_post(id));
create policy social_posts_insert on public.social_posts for insert to authenticated
  with check (author_id = (select auth.uid()) and public.is_active_viewer()
              and (shared_post_id is null or public.can_view_post(shared_post_id)));
create policy social_posts_update on public.social_posts for update to authenticated
  using (author_id = (select auth.uid()) and deleted_at is null)
  with check (author_id = (select auth.uid()));
create policy social_posts_delete on public.social_posts for delete to authenticated
  using (author_id = (select auth.uid()));

create policy social_audience_author_all on public.social_post_audience for all to authenticated
  using (public.is_post_author(post_id))
  with check (public.is_post_author(post_id) and profile_id <> (select auth.uid()));
create policy social_audience_self_read on public.social_post_audience for select to authenticated
  using (profile_id = (select auth.uid()));

create policy social_media_select on public.social_post_media for select to authenticated
  using (public.can_view_post(post_id));
create policy social_media_author_write on public.social_post_media for insert to authenticated
  with check (public.is_post_author(post_id));
create policy social_media_author_delete on public.social_post_media for delete to authenticated
  using (public.is_post_author(post_id));

create policy social_reactions_select on public.social_post_reactions for select to authenticated
  using (public.can_view_post(post_id));
create policy social_reactions_insert on public.social_post_reactions for insert to authenticated
  with check (user_id = (select auth.uid()) and public.can_view_post(post_id));
create policy social_reactions_update on public.social_post_reactions for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and public.can_view_post(post_id));
create policy social_reactions_delete on public.social_post_reactions for delete to authenticated
  using (user_id = (select auth.uid()));

create policy social_comments_select on public.social_post_comments for select to authenticated
  using (public.can_view_post(post_id) and deleted_at is null);
create policy social_comments_insert on public.social_post_comments for insert to authenticated
  with check (author_id = (select auth.uid()) and public.can_view_post(post_id)
              and public.comment_matches_post(post_id, parent_id));
create policy social_comments_update on public.social_post_comments for update to authenticated
  using (author_id = (select auth.uid()) and deleted_at is null)
  with check (author_id = (select auth.uid()));
create policy social_comments_delete on public.social_post_comments for delete to authenticated
  using (author_id = (select auth.uid()) or public.is_post_author(post_id));

create policy social_saves_own_select on public.social_post_saves for select to authenticated
  using (user_id = (select auth.uid()));
create policy social_saves_own_insert on public.social_post_saves for insert to authenticated
  with check (user_id = (select auth.uid()) and public.can_view_post(post_id));
create policy social_saves_own_delete on public.social_post_saves for delete to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.social_posts, public.social_post_audience, public.social_post_media,
  public.social_post_reactions, public.social_post_comments, public.social_post_saves from anon, authenticated, public;
grant select, insert, delete on public.social_posts to authenticated;
grant update (body, visibility, kind, updated_at, deleted_at) on public.social_posts to authenticated;
grant select, insert, delete on public.social_post_audience to authenticated;
grant select, insert, delete on public.social_post_media to authenticated;
grant select, insert, delete on public.social_post_reactions to authenticated;
grant update (reaction) on public.social_post_reactions to authenticated;
grant select, insert, delete on public.social_post_comments to authenticated;
grant update (body, updated_at, deleted_at) on public.social_post_comments to authenticated;
grant select, insert, delete on public.social_post_saves to authenticated;

-- ---------------------------------------------------------------- feed
-- Keyset-paginated home feed. Security definer so that author display fields can be
-- read, but every row passes can_view_post(); only allow-listed fields are returned.
create or replace function public.get_social_feed(
  p_before_created timestamptz default null,
  p_before_id uuid default null,
  p_limit integer default 20
)
returns table (
  post_id uuid, author_id uuid, author_name text, author_username text,
  author_headline text, author_avatar text,
  kind text, body text, visibility text, shared_post_id uuid,
  created_at timestamptz, updated_at timestamptz,
  reaction_counts jsonb, my_reaction text, comment_count bigint, saved boolean
)
language sql stable security definer set search_path = '' set row_security = off as $$
  select
    s.id, s.author_id, p.full_name, p.username, pp.headline, pp.avatar_url,
    s.kind, s.body, s.visibility, s.shared_post_id, s.created_at, s.updated_at,
    coalesce((select jsonb_object_agg(r.reaction, r.n)
              from (select reaction, count(*) n from public.social_post_reactions where post_id = s.id group by reaction) r), '{}'::jsonb),
    (select reaction from public.social_post_reactions where post_id = s.id and user_id = (select auth.uid())),
    (select count(*) from public.social_post_comments c where c.post_id = s.id and c.deleted_at is null),
    exists (select 1 from public.social_post_saves v where v.post_id = s.id and v.user_id = (select auth.uid()))
  from public.social_posts s
  join public.profiles p on p.id = s.author_id
  left join public.professional_profiles pp on pp.profile_id = s.author_id
  where (select auth.uid()) is not null
    and s.deleted_at is null
    and (p_before_created is null or (s.created_at, s.id) < (p_before_created, coalesce(p_before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
    and public.can_view_post(s.id)
  order by s.created_at desc, s.id desc
  limit least(greatest(coalesce(p_limit, 20), 1), 50)
$$;
revoke all on function public.get_social_feed(timestamptz, uuid, integer) from public, anon;
grant execute on function public.get_social_feed(timestamptz, uuid, integer) to authenticated;

commit;
