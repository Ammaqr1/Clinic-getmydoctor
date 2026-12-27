-- GetMyDoctor: Clinic gallery photos stored in Supabase Storage.
-- Owners pick up to 3 Google Maps photos (first = cover); they are copied into the
-- public `clinic-photos` bucket and their public URLs are kept in clinics.photo_urls.

alter table public.clinics
  add column if not exists photo_urls text[] not null default '{}';

alter table public.clinics
  drop constraint if exists clinics_photo_urls_max3;
alter table public.clinics
  add constraint clinics_photo_urls_max3 check (coalesce(array_length(photo_urls, 1), 0) <= 3);

grant select (photo_urls) on public.clinics to anon, authenticated;
grant update (photo_urls) on public.clinics to authenticated;

-- Public bucket (images only, 2 MB each)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('clinic-photos', 'clinic-photos', true, 2097152,
        array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Object path convention: <clinic_id>/<filename>. Only clinic owners/admins may write.
drop policy if exists clinic_photos_insert on storage.objects;
create policy clinic_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'clinic-photos'
              and public.has_clinic_role((storage.foldername(name))[1], array['owner','admin']));

drop policy if exists clinic_photos_update on storage.objects;
create policy clinic_photos_update on storage.objects for update to authenticated
  using (bucket_id = 'clinic-photos'
         and public.has_clinic_role((storage.foldername(name))[1], array['owner','admin']));

drop policy if exists clinic_photos_delete on storage.objects;
create policy clinic_photos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'clinic-photos'
         and public.has_clinic_role((storage.foldername(name))[1], array['owner','admin']));
