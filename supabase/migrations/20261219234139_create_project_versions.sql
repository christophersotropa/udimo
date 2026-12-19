-- Build 78: version history.
--
-- A version is a copy of a project as it was at one moment: made on each
-- Save to cloud, every ten minutes or so while autosaving, and around a
-- restore. Versions never change once made, and restoring one adds a new
-- version rather than deleting anything.
--
-- The newest 50 versions of each project are kept; older ones are removed
-- as new ones arrive, so one busy project can't fill the database.

create table public.project_versions (
  id uuid primary key default gen_random_uuid(),
  -- Deleting a project deletes its versions.
  project_id uuid not null
    references public.projects (id) on delete cascade,
  owner_id uuid not null default auth.uid()
    references auth.users (id) on delete cascade,
  -- Why it was made: Save to cloud, autosave, the state just before a
  -- restore, or the restored copy itself.
  kind text not null
    check (kind in ('manual', 'auto', 'before-restore', 'restored')),
  -- The same project file JSON and limits as projects.document.
  document jsonb not null
    check (octet_length(document::text) <= 5 * 1024 * 1024),
  thumbnail text
    check (
      thumbnail is null
      or (
        thumbnail ~ '^data:image/(webp|png|jpeg);base64,[A-Za-z0-9+/]+=*$'
        and octet_length(thumbnail) <= 200 * 1024
      )
    ),
  created_at timestamptz not null default now()
);

comment on table public.project_versions is
  'Saved copies of Udimo cloud projects (version history). Owner-only (RLS).';

-- "This project's versions, newest first": the History dialog's query.
create index project_versions_project_created_idx
  on public.project_versions (project_id, created_at desc);

-- Keeps the newest 50 versions of the project that just got a new one.
create function public.prune_project_versions()
returns trigger
language plpgsql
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

create trigger project_versions_prune
  after insert on public.project_versions
  for each row execute function public.prune_project_versions();

-- Row Level Security: read, add and delete your own versions. There's no
-- update rule, so a version can't be changed after it's made. Adding one
-- also checks that the project is yours.
alter table public.project_versions enable row level security;

create policy "Owners can read their versions"
  on public.project_versions for select
  to authenticated
  using ((select auth.uid()) = owner_id);

create policy "Owners can add versions of their projects"
  on public.project_versions for insert
  to authenticated
  with check (
    (select auth.uid()) = owner_id
    and exists (
      select 1 from public.projects
      where projects.id = project_id
        and projects.owner_id = (select auth.uid())
    )
  );

create policy "Owners can delete their versions"
  on public.project_versions for delete
  to authenticated
  using ((select auth.uid()) = owner_id);
