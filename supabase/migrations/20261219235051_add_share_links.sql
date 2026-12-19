-- Build 79: share links.
--
-- A shared project has a share_token: 32 random hex characters, made by the
-- database. Its link is the editor's address plus ?share=<token>. Anyone
-- with the link can view the project (not change it, and not its history);
-- turning the link off clears the token, so the old link stops working.
--
-- Viewers read a shared project through get_shared_project(token) below,
-- not through the table: Row Level Security still only lets owners read
-- `projects`, and the function hands out one project's name and design, and
-- only for the right token.

alter table public.projects
  add column share_token text unique
    check (share_token ~ '^[0-9a-f]{32}$');

-- updated_at should mean "the design changed" (the editor's conflict check
-- compares it). Turning a link on or off isn't that, so the trigger now
-- only runs when a save writes the name, design or picture.
drop trigger projects_set_updated_at on public.projects;
create trigger projects_set_updated_at
  before update of name, document, thumbnail on public.projects
  for each row execute function public.set_updated_at();

-- Turns sharing on for one of your projects and returns its token (the same
-- one if it's already on). Runs as you (security invoker), so the update
-- rules still apply: it can only touch your own projects.
create function public.enable_project_share(target_project_id uuid)
returns text
language sql
security invoker
set search_path = ''
as $$
  update public.projects
  set share_token = coalesce(share_token, replace(gen_random_uuid()::text, '-', ''))
  where id = target_project_id
    and owner_id = (select auth.uid())
  returning share_token;
$$;

revoke execute on function public.enable_project_share(uuid) from public, anon;
grant execute on function public.enable_project_share(uuid) to authenticated;

-- A shared project's name and design, for anyone with its token, signed in
-- or not. Security definer: it runs with the table owner's rights to get
-- past Row Level Security, so it must only ever return the one row whose
-- token matches, and never anything else (no owner, no history).
create function public.get_shared_project(token text)
returns table (name text, document jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  select p.name, p.document
  from public.projects as p
  where token is not null
    and p.share_token = token;
$$;

revoke execute on function public.get_shared_project(text) from public;
grant execute on function public.get_shared_project(text) to anon, authenticated;
