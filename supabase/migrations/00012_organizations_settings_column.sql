-- Asegura columna settings en organizations (requerida para marca blanca)
alter table public.organizations
  add column if not exists settings jsonb not null default '{}'::jsonb;

comment on column public.organizations.settings is 'Configuración JSON: branding (logoPath, customName, primaryColor), etc.';
