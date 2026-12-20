-- Build 93: comments pinned to elements.
--
-- A comment is a short note on one element of a cloud project (its node
-- id in the document). A reply is a comment with a parent: replies go one
-- level deep, and always sit on their parent's element. A top-level
-- comment and its replies make a thread, which anyone in the project can
-- mark resolved (and reopen).
--
-- Comments live in their own table, not in the project's document, so
-- they're never undone, exported to Roblox or copied into a version.
--
-- Who can do what: the project's owner and editors can read and add
-- comments and resolve threads. You can delete your own comments; the
-- owner can delete anyone's. Nobody can change what a comment says.

create table public.project_comments (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null
    references public.projects (id) on delete cascade,
  -- Deleting a comment deletes its replies.
  parent_id uuid
    references public.project_comments (id) on delete cascade,
  -- The element it's pinned to. Kept even if the element is deleted, so
  -- the note isn't lost (the panel says the element is gone).
  node_id text not null check (char_length(node_id) between 1 and 100),
  -- Filled in by the database (see the trigger below), never by the
  -- browser. Deleting an account deletes the comments it wrote.
  author_id uuid not null default auth.uid()
    references auth.users (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  -- Only a top-level comment is ever marked resolved (rule below).
  resolved boolean not null default false,
  created_at timestamptz not null default now()
);

comment on table public.project_comments is
  'Comments pinned to elements of Udimo projects. Owner and editors only (RLS).';

-- "This project's comments, oldest first": the only way they're read.
create index project_comments_project_idx
  on public.project_comments (project_id, created_at);
-- Foreign keys aren't indexed by themselves; these keep deletes quick.
create index project_comments_parent_idx
  on public.project_comments (parent_id);
create index project_comments_author_idx
  on public.project_comments (author_id);

-- Runs before each new comment is stored. It makes the author whoever is
-- signed in (whatever the browser sent), and keeps replies tidy: a reply's
-- parent must be a top-level comment of the same project, and the reply is
-- pinned to the parent's element.
create function public.prepare_project_comment()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  parent public.project_comments;
begin
  new.author_id := (select auth.uid());
  new.resolved := false;
  new.created_at := now();
  if new.parent_id is not null then
    select * into parent
    from public.project_comments
    where id = new.parent_id;
    if parent.id is null
      or parent.project_id <> new.project_id
      or parent.parent_id is not null
    then
      -- 23514 is Postgres's "check failed" code.
      raise exception 'A reply must answer a comment in the same project.'
        using errcode = '23514';
    end if;
    new.node_id := parent.node_id;
  end if;
  return new;
end;
$$;

create trigger project_comments_prepare
  before insert on public.project_comments
  for each row execute function public.prepare_project_comment();

-- ---------------------------------------------------------------------------
-- Row Level Security. The grants also limit columns: a new comment can only
-- set its project, parent, element and text, and an update can only change
-- `resolved`.

alter table public.project_comments enable row level security;

revoke all on public.project_comments from anon, authenticated;
grant select, delete on public.project_comments to authenticated;
grant insert (project_id, parent_id, node_id, body)
  on public.project_comments to authenticated;
grant update (resolved) on public.project_comments to authenticated;

create policy "Owners and editors can read comments"
  on public.project_comments for select
  to authenticated
  using (
    public.is_project_owner(project_id)
    or public.is_project_member(project_id)
  );

create policy "Owners and editors can comment"
  on public.project_comments for insert
  to authenticated
  with check (
    (select auth.uid()) = author_id
    and (
      public.is_project_owner(project_id)
      or public.is_project_member(project_id)
    )
  );

create policy "Owners and editors can resolve threads"
  on public.project_comments for update
  to authenticated
  using (
    public.is_project_owner(project_id)
    or public.is_project_member(project_id)
  )
  with check (
    parent_id is null
    and (
      public.is_project_owner(project_id)
      or public.is_project_member(project_id)
    )
  );

create policy "Authors and owners can delete comments"
  on public.project_comments for delete
  to authenticated
  using (
    (select auth.uid()) = author_id
    or public.is_project_owner(project_id)
  );

-- A project's comments with each author's name and picture, oldest first.
-- Like get_project_members: names live in auth.users, which the browser
-- can't read, so this hands out just those two things, and only to the
-- project's owner and editors. Never an email address.
create function public.get_project_comments(target_project_id uuid)
returns table (
  id uuid,
  parent_id uuid,
  node_id text,
  author_id uuid,
  author_name text,
  author_avatar_url text,
  body text,
  resolved boolean,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    c.id,
    c.parent_id,
    c.node_id,
    c.author_id,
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
    c.body,
    c.resolved,
    c.created_at
  from public.project_comments as c
  join auth.users as u on u.id = c.author_id
  where c.project_id = target_project_id
    and (
      public.is_project_owner(target_project_id)
      or public.is_project_member(target_project_id)
    )
  order by c.created_at, c.id;
$$;

revoke execute on function public.get_project_comments(uuid) from public, anon;
grant execute on function public.get_project_comments(uuid) to authenticated;
