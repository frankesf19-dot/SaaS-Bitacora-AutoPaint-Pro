-- Columnas dedicadas para marca blanca (fuente de verdad junto a settings.branding)
alter table public.organizations
  add column if not exists custom_name text,
  add column if not exists primary_color text;

comment on column public.organizations.custom_name is 'Nombre comercial white-label mostrado en sidebar y título del navegador.';
comment on column public.organizations.primary_color is 'Color primario hex (#RRGGBB) para tema de la organización.';

-- Migrar valores previos guardados solo en settings.branding
update public.organizations o
set
  custom_name = nullif(trim(o.settings->'branding'->>'customName'), ''),
  primary_color = nullif(trim(o.settings->'branding'->>'primaryColor'), '')
where o.settings is not null
  and jsonb_typeof(o.settings->'branding') = 'object'
  and (
    (o.custom_name is null and nullif(trim(o.settings->'branding'->>'customName'), '') is not null)
    or (o.primary_color is null and nullif(trim(o.settings->'branding'->>'primaryColor'), '') is not null)
  );
