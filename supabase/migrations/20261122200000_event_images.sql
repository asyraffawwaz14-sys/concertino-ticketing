-- Event images: one poster per show, shown on the homepage card and the event page.
-- Files live in a public bucket (anyone can view); only admins can upload, replace or delete them.

alter table public.events add column image_path text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('event-images', 'event-images', true, 5242880, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

create policy "Admins manage event images"
  on storage.objects for all
  to authenticated
  using (bucket_id = 'event-images' and public.is_admin())
  with check (bucket_id = 'event-images' and public.is_admin());
