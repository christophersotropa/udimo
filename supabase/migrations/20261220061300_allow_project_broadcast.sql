-- Build 90: live cursors and selections.
--
-- Presence (build 89) is for things that change rarely: who is here. A
-- moving pointer changes many times a second, and for that Realtime has
-- Broadcast: a message sent to everyone else on the channel, passed along
-- and forgotten (nothing is stored).
--
-- So the two rules on a project's channel now allow Broadcast as well as
-- Presence. Who may join is unchanged: the project's owner and its editors
-- (can_join_project_channel, from the build 89 migration).

drop policy "Project people can see who is here" on realtime.messages;
drop policy "Project people can say they are here" on realtime.messages;

-- Receiving: who is here, and what the others send.
create policy "Project people can listen on its channel"
  on realtime.messages for select
  to authenticated
  using (
    realtime.messages.extension in ('presence', 'broadcast')
    and public.can_join_project_channel((select realtime.topic()))
  );

-- Sending: announcing yourself, and your own pointer and selection.
create policy "Project people can send on its channel"
  on realtime.messages for insert
  to authenticated
  with check (
    realtime.messages.extension in ('presence', 'broadcast')
    and public.can_join_project_channel((select realtime.topic()))
  );
