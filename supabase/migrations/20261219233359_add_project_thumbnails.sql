-- Build 77: a small picture of each cloud project, for the Open dialog.
--
-- Stored in the row itself as a data URL (the image written out as text),
-- not as a file in Supabase Storage: a thumbnail is around 10 KB, so this
-- keeps it under the same Row Level Security rules as the project, deletes
-- it with the project, and lets the project list fetch the pictures in the
-- same request.
--
-- The checks keep it to what the editor makes: a small WebP, PNG or JPEG
-- picture (never SVG, which can hold scripts), at most 200 KB.

alter table public.projects
  add column thumbnail text
    check (
      thumbnail is null
      or (
        thumbnail ~ '^data:image/(webp|png|jpeg);base64,[A-Za-z0-9+/]+=*$'
        and octet_length(thumbnail) <= 200 * 1024
      )
    );

comment on column public.projects.thumbnail is
  'A small picture of the design (data URL), shown in the project list.';
