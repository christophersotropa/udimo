-- Build 88: project members.
--
-- Until now a project was visible to its owner only. This adds editors:
-- other signed-in people who can open and save one project. They join by
-- opening the project's invite link (the editor's address plus
-- ?invite=<token>); the owner can remove them and turn the link off.
--
-- What an editor can do: open the project, save it, see its version history
-- and add versions. What only the owner can do: delete it, make or turn off
-- its links, see the invite link, remove people.
--
-- Two new tables:
--   project_members  who (besides the owner) can edit which project
--   project_invites  each project's invite link token, if it has one

create table public.project_members (
  project_id uuid not null
    references public.projects (id) on delete cascade,
  -- Deleting an account removes it from every project it joined.
  user_id uuid not null
    references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  -- One row per person per project.
  primary key (project_id, user_id)
);

comment on table public.project_members is
  'Who can edit a Udimo project besides its owner. Added only by join_project().';

-- "The projects I've joined": used by every check below.
create index project_members_user_idx
  on public.project_members (user_id);

-- The invite token lives in its own table, not as a column of `projects`,
-- because Row Level Security hides whole rows, not single columns: an
-- editor can read a project's row, and must not be able to read its invite
-- link from it.
create table public.project_invites (
  project_id uuid primary key
    references public.projects (id) on delete cascade,
  -- 32 random hex characters, made by the database, like a share token.
  token text not null unique
    default replace(gen_random_uuid()::text, '-', '')
    check (token ~ '^[0-9a-f]{32}$'),
  created_at timestamptz not null default now()
);

comment on table public.project_invites is
  'Invite (edit) link tokens of Udimo projects. Owner-only (RLS).';

-- Two questions the rules below keep asking: "is this project mine?" and
-- "have I joined it?". They're functions marked security definer (they run
-- with the table owner's rights, skipping Row Level Security) for one
-- reason: the rule on `projects` looks at `project_members`, and the rule
-- on `project_members` looks at `projects`. Written as plain queries, each
-- rule would trigger the other for ever, and Postgres refuses with
-- "infinite recursion". They only ever answer about the caller, so they
-- give nothing away.
create function public.is_project_owner(target_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.projects
    where id = target_project_id
      and owner_id = (select auth.uid())
  );
$$;

create function public.is_project_member(target_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.project_members
    where project_id = target_project_id
      and user_id = (select auth.uid())
  );
$$;

revoke execute on function public.is_project_owner(uuid) from public, anon;
revoke execute on function public.is_project_member(uuid) from public, anon;
grant execute on function public.is_project_owner(uuid) to authenticated;
grant execute on function public.is_project_member(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- projects: editors can now read and save. Creating and deleting stay
-- owner-only (those two rules are unchanged).

drop policy "Owners can read their projects" on public.projects;
create policy "Owners and editors can read projects"
  on public.projects for select
  to authenticated
  using (
    (select auth.uid()) = owner_id
    or public.is_project_member(id)
  );

drop policy "Owners can update their projects" on public.projects;
create policy "Owners and editors can update projects"
  on public.projects for update
  to authenticated
  using (
    (select auth.uid()) = owner_id
    or public.is_project_member(id)
  )
  with check (
    (select auth.uid()) = owner_id
    or public.is_project_member(id)
  );

-- The update rule above lets an editor change the row, and a rule can't
-- say which columns. So this trigger (a function the database runs before
-- each such update) refuses the two changes that must stay the owner's:
-- who owns the project, and its share link. Without it an editor could
-- make themselves the owner.
--
-- auth.uid() is null for Supabase's own tools (the dashboard, the
-- delete-account function), which aren't a signed-in user: they pass.
create function public.protect_project_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null
    and (select auth.uid()) <> old.owner_id
    and (
      new.owner_id is distinct from old.owner_id
      or new.share_token is distinct from old.share_token
    )
  then
    -- 42501 is Postgres's "not allowed" code, the one a failed rule gives.
    raise exception 'Only the owner can change who owns or shares a project.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger projects_protect_fields
  before update of owner_id, share_token on public.projects
  for each row execute function public.protect_project_fields();

-- ---------------------------------------------------------------------------
-- project_members: you can see and delete your own row (leave a project);
-- an owner can see and delete their project's rows (remove someone). There
-- is no rule for adding or changing rows, so the only way in is
-- join_project() below.

alter table public.project_members enable row level security;

revoke all on public.project_members from anon, authenticated;
grant select, delete on public.project_members to authenticated;

create policy "Members and owners can read memberships"
  on public.project_members for select
  to authenticated
  using (
    (select auth.uid()) = user_id
    or public.is_project_owner(project_id)
  );

create policy "Members can leave and owners can remove"
  on public.project_members for delete
  to authenticated
  using (
    (select auth.uid()) = user_id
    or public.is_project_owner(project_id)
  );

-- ---------------------------------------------------------------------------
-- project_invites: the owner only. Making the link is adding the row (the
-- database fills in the token); turning it off is deleting the row.

alter table public.project_invites enable row level security;

revoke all on public.project_invites from anon, authenticated;
grant select, insert, delete on public.project_invites to authenticated;

create policy "Owners can read their invite link"
  on public.project_invites for select
  to authenticated
  using (public.is_project_owner(project_id));

create policy "Owners can make an invite link"
  on public.project_invites for insert
  to authenticated
  with check (public.is_project_owner(project_id));

create policy "Owners can turn their invite link off"
  on public.project_invites for delete
  to authenticated
  using (public.is_project_owner(project_id));

-- Joins the project an invite link belongs to, and returns its id (null
-- when the link doesn't work). Security definer, because the caller can't
-- read invites or add memberships themselves: so it must only ever add the
-- caller, to the one project whose token matches.
create function public.join_project(invite_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  target uuid;
begin
  if me is null then
    raise exception 'Sign in to join a project.' using errcode = '42501';
  end if;
  select i.project_id into target
  from public.project_invites as i
  where invite_token is not null
    and i.token = invite_token;
  if target is null then
    return null;
  end if;
  -- The owner opening their own link is already in: nothing to add.
  if not exists (
    select 1 from public.projects as p
    where p.id = target and p.owner_id = me
  ) then
    insert into public.project_members (project_id, user_id)
    values (target, me)
    on conflict do nothing; -- joined before
  end if;
  return target;
end;
$$;

revoke execute on function public.join_project(text) from public, anon;
grant execute on function public.join_project(text) to authenticated;

-- A project's editors with the name and picture to show for each, for the
-- Share dialog. Names live in auth.users, which the browser can't read, so
-- this hands out just those two things, and only to the project's owner
-- and its editors. Never an email address.
create function public.get_project_members(target_project_id uuid)
returns table (
  user_id uuid,
  name text,
  avatar_url text,
  joined_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    m.user_id,
    -- Each sign-in provider names these differently (see auth/account.ts).
    coalesce(
      nullif(u.raw_user_meta_data ->> 'full_name', ''),
      nullif(u.raw_user_meta_data ->> 'name', ''),
      nullif(u.raw_user_meta_data ->> 'nickname', ''),
      nullif(u.raw_user_meta_data ->> 'preferred_username', ''),
      nullif(u.raw_user_meta_data ->> 'user_name', ''),
      nullif(u.raw_user_meta_data ->> 'username', '')
    ),
    coalesce(
      nullif(u.raw_user_meta_data ->> 'avatar_url', ''),
      nullif(u.raw_user_meta_data ->> 'picture', '')
    ),
    m.created_at
  from public.project_members as m
  join auth.users as u on u.id = m.user_id
  where m.project_id = target_project_id
    and (
      public.is_project_owner(target_project_id)
      or public.is_project_member(target_project_id)
    )
  order by m.created_at;
$$;

revoke execute on function public.get_project_members(uuid) from public, anon;
grant execute on function public.get_project_members(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- project_versions: the history belongs to the project now, not to whoever
-- saved each version. Everyone who can edit a project sees all of its
-- versions and can add to them.

-- owner_id is who saved the version. If that person deletes their account,
-- the version stays (it's part of someone else's project) with nobody's
-- name on it, instead of being deleted with them.
alter table public.project_versions
  alter column owner_id drop not null,
  drop constraint project_versions_owner_id_fkey,
  add constraint project_versions_owner_id_fkey
    foreign key (owner_id) references auth.users (id) on delete set null;

drop policy "Owners can read their versions" on public.project_versions;
create policy "Owners and editors can read versions"
  on public.project_versions for select
  to authenticated
  using (
    public.is_project_owner(project_id)
    or public.is_project_member(project_id)
  );

drop policy "Owners can add versions of their projects"
  on public.project_versions;
create policy "Owners and editors can add versions"
  on public.project_versions for insert
  to authenticated
  with check (
    (select auth.uid()) = owner_id
    and (
      public.is_project_owner(project_id)
      or public.is_project_member(project_id)
    )
  );

drop policy "Owners can delete their versions" on public.project_versions;
create policy "Owners can delete versions of their projects"
  on public.project_versions for delete
  to authenticated
  using (public.is_project_owner(project_id));

-- Keeping the newest 50 means deleting old versions, which an editor isn't
-- allowed to do by hand. Security definer lets the trigger do it whoever
-- saved. (A trigger function can't be called from the browser.)
create or replace function public.prune_project_versions()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.project_versions
  where project_id = new.project_id
    and id not in (
      select id from public.project_versions
      where project_id = new.project_id
      order by created_at desc
      limit 50
    );
  return null;
end;
$$;
