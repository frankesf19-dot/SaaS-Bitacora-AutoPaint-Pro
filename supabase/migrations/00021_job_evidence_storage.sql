-- Políticas RLS del bucket job-evidence (lectura/subida por tenant).
-- Sin esto, upload y createSignedUrl fallan con "new row violates row-level security policy".

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('job-evidence', 'job-evidence', false, 5242880, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "job_evidence_storage_select" on storage.objects;
drop policy if exists "job_evidence_storage_insert" on storage.objects;
drop policy if exists "job_evidence_storage_update" on storage.objects;
drop policy if exists "job_evidence_storage_delete" on storage.objects;

create policy "job_evidence_storage_select"
  on storage.objects for select
  using (
    bucket_id = 'job-evidence'
    and (storage.foldername(name))[1] = public.current_organization_id()::text
  );

create policy "job_evidence_storage_insert"
  on storage.objects for insert
  with check (
    bucket_id = 'job-evidence'
    and (storage.foldername(name))[1] = public.current_organization_id()::text
    and public.current_user_role() in ('DISTRIBUIDOR', 'BITACORISTA', 'PINTOR')
  );

create policy "job_evidence_storage_update"
  on storage.objects for update
  using (
    bucket_id = 'job-evidence'
    and (storage.foldername(name))[1] = public.current_organization_id()::text
  )
  with check (
    bucket_id = 'job-evidence'
    and (storage.foldername(name))[1] = public.current_organization_id()::text
    and public.current_user_role() in ('DISTRIBUIDOR', 'BITACORISTA', 'PINTOR')
  );

create policy "job_evidence_storage_delete"
  on storage.objects for delete
  using (
    bucket_id = 'job-evidence'
    and (storage.foldername(name))[1] = public.current_organization_id()::text
    and public.current_user_role() in ('DISTRIBUIDOR', 'BITACORISTA', 'PINTOR')
  );

-- Lectura de metadatos de evidencia para roles que auditan OT (GERENTE, etc.)
drop policy if exists "job_order_evidence_select_audit" on public.job_order_evidence;

create policy "job_order_evidence_select_audit"
  on public.job_order_evidence for select
  using (
    public.row_in_user_organization(organization_id)
    and public.current_user_role() in ('DISTRIBUIDOR', 'BITACORISTA', 'GERENTE', 'PINTOR', 'ADMINISTRADOR')
  );
