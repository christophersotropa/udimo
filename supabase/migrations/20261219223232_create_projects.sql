-- Build 75: cloud projects.
--
-- One row per saved project. `document` holds the same JSON as a project
-- file (.udimo.json: format, version, document), so the editor checks it with
-- the same code when it loads, and old projects upgrade the same way.
--
-- Security: the browser talks to this table directly with the public
-- publishable key, so Row Level Security (RLS) is what keeps projects
-- private. With RLS on, a row is invisible unless a policy below allows it,
-- and every policy only allows the signed-in owner.

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  -- Filled in by the database from the signed-in user, never trusted from
  -- the browser. Deleting the account deletes its projects (on delete
  -- cascade).
  owner_id uuid not null default auth.uid()
    references auth.users (id) on delete cascade,
  name text not null
    check (char_length(name) between 1 and 100),
  -- The project file's JSON. Capped at 5 MB, the same limit as opening a
  -- project file, so one row can't fill the free plan's database.
  document jsonb not null
    check (octet_length(document::text) <= 5 * 1024 * 1024),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.projects is
  'Udimo projects saved to the cloud. Each row is visible only to its owner (RLS).';

-- "My projects, newest first" is the main query (the Open dialog).
create index projects_owner_updated_idx
  on public.projects (owner_id, updated_at desc);

-- updated_at is set by the database on every change, so the browser can't
-- fake it. The editor compares it to spot a project changed in another tab.
create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger projects_set_updated_at
  before update on public.projects
  for each row execute function public.set_updated_at();

-- Row Level Security: on, with one rule per action. `to authenticated`
-- means signed-in users only; signed-out visitors (the anon role) match no
-- rule, so they see nothing. `(select auth.uid())` is written that way so
-- Postgres works it out once per query, not once per row.
alter table public.projects enable row level security;

create policy "Owners can read their projects"
  on public.projects for select
  to authenticated
  using ((select auth.uid()) = owner_id);

create policy "Owners can create projects"
  on public.projects for insert
  to authenticated
  with check ((select auth.uid()) = owner_id);

-- `using` picks which rows can be changed; `with check` stops a change from
-- handing a project to someone else.
create policy "Owners can update their projects"
  on public.projects for update
  to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

create policy "Owners can delete their projects"
  on public.projects for delete
  to authenticated
  using ((select auth.uid()) = owner_id);
