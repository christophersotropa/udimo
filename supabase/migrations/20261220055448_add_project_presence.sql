-- Build 89: who's here.
--
-- Each project gets a live channel, a named line that open browsers join to
-- hear about each other, run by Supabase Realtime. This build uses its
-- Presence feature: everyone on the channel announces themselves (a name
-- and a picture), and the others see who has the project open.
--
-- The channel is private. For a private channel, Realtime asks the database
-- whether the person may join, by checking the rules on its own table,
-- realtime.messages, as that person. So the rules below are the lock on the
-- door. Nothing is stored in that table for Presence; it's only where the
-- rules live.
--
-- One step isn't in this file because it's a dashboard setting: Realtime
-- Settings > turn off "Allow public access", so that only private channels
-- exist at all.

-- The channel's name is 'project:' followed by the project's id. This
-- answers "may the caller join that channel?": only for a name of exactly
-- that shape, and only the project's owner and its editors. Security
-- definer for the same reason as is_project_owner(): it has to look at
-- tables the caller's own rules wouldn't let it read in full.
create function public.can_join_project_channel(topic text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    -- Checked before the cast below: text that isn't a uuid would make the
    -- cast fail with an error instead of a plain "no".
    when topic ~ '^project:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then
      public.is_project_owner(substring(topic from 9)::uuid)
      or public.is_project_member(substring(topic from 9)::uuid)
    else false
  end;
$$;

revoke execute on function public.can_join_project_channel(text)
  from public, anon;
grant execute on function public.can_join_project_channel(text)
  to authenticated;

-- Row Level Security is already on for realtime.messages (Supabase owns
-- the table), so only the rules are added. `extension` says which Realtime
-- feature a message belongs to: only Presence is allowed for now. Sending
-- changes (Broadcast) arrives with the builds that need it.

-- Hearing who's here.
create policy "Project people can see who is here"
  on realtime.messages for select
  to authenticated
  using (
    realtime.messages.extension = 'presence'
    and public.can_join_project_channel((select realtime.topic()))
  );

-- Announcing yourself.
create policy "Project people can say they are here"
  on realtime.messages for insert
  to authenticated
  with check (
    realtime.messages.extension = 'presence'
    and public.can_join_project_channel((select realtime.topic()))
  );
