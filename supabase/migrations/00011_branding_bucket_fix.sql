-- Ajustes bucket branding: MIME image/jpg y políticas idempotentes
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'branding',
  'branding',
  false,
  2097152,
  array['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/svg+xml']
)
on conflict (id) do update set
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "branding_storage_select" on storage.objects;
drop policy if exists "branding_storage_insert" on storage.objects;
drop policy if exists "branding_storage_update" on storage.objects;
drop policy if exists "branding_storage_delete" on storage.objects;

create policy "branding_storage_select"
  on storage.objects for select
  using (
    bucket_id = 'branding'
    and (storage.foldername(name))[1] = public.current_organization_id()::text
  );

create policy "branding_storage_insert"
  on storage.objects for insert
  with check (
    bucket_id = 'branding'
    and (storage.foldername(name))[1] = public.current_organization_id()::text
    and public.is_distributor()
  );

create policy "branding_storage_update"
  on storage.objects for update
  using (
    bucket_id = 'branding'
    and (storage.foldername(name))[1] = public.current_organization_id()::text
    and public.is_distributor()
  )
  with check (
    bucket_id = 'branding'
    and (storage.foldername(name))[1] = public.current_organization_id()::text
    and public.is_distributor()
  );

create policy "branding_storage_delete"
  on storage.objects for delete
  using (
    bucket_id = 'branding'
    and (storage.foldername(name))[1] = public.current_organization_id()::text
    and public.is_distributor()
  );
