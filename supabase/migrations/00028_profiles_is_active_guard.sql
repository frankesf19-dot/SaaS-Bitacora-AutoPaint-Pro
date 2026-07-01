-- Idempotent guard: logical deactivation flag on profiles (preserves work-order history).
alter table public.profiles
  add column if not exists is_active boolean;

update public.profiles
set is_active = true
where is_active is null;

alter table public.profiles
  alter column is_active set default true,
  alter column is_active set not null;

create index if not exists profiles_org_active_idx
  on public.profiles (organization_id)
  where is_active = true;
