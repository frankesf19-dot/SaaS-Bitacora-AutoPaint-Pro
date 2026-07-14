-- Ejecutar UNA VEZ en Supabase → SQL Editor (proyecto de producción)
-- Luego: npx tsx --env-file=.env.local scripts/provision-distributor-orgs.ts

-- 1) Función de limpieza (idempotente)
create or replace function public.purge_ghost_auth_email(p_email text)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_email text := lower(trim(p_email));
  v_ids uuid[];
  v_deleted int := 0;
begin
  if v_email is null or v_email = '' then
    raise exception 'email requerido';
  end if;

  if auth.role() <> 'service_role' then
    raise exception 'purge_ghost_auth_email requiere service_role';
  end if;

  select coalesce(array_agg(u.id), '{}'::uuid[])
    into v_ids
  from auth.users u
  where lower(u.email) = v_email;

  if cardinality(v_ids) = 0 then
    return jsonb_build_object('email', v_email, 'deleted', 0, 'ids', '[]'::jsonb);
  end if;

  delete from auth.identities i where i.user_id = any (v_ids);
  delete from auth.sessions s where s.user_id = any (v_ids);
  -- refresh_tokens.user_id es varchar en GoTrue, no uuid
  delete from auth.refresh_tokens r
  where r.user_id = any (array(select x::text from unnest(v_ids) as x));
  delete from auth.users u where u.id = any (v_ids);
  get diagnostics v_deleted = row_count;

  return jsonb_build_object(
    'email', v_email,
    'deleted', v_deleted,
    'ids', to_jsonb(v_ids)
  );
end;
$$;

revoke all on function public.purge_ghost_auth_email(text) from public;
revoke all on function public.purge_ghost_auth_email(text) from anon, authenticated;
grant execute on function public.purge_ghost_auth_email(text) to service_role;

-- 2) Purga inmediata del fantasma (bypass del check service_role en SQL Editor)
do $$
declare
  v_ids uuid[];
begin
  select coalesce(array_agg(u.id), '{}'::uuid[])
    into v_ids
  from auth.users u
  where lower(u.email) = 'yatu@yatu.com';

  if cardinality(v_ids) > 0 then
    delete from auth.identities i where i.user_id = any (v_ids);
    delete from auth.sessions s where s.user_id = any (v_ids);
    -- refresh_tokens.user_id es varchar en GoTrue, no uuid
    delete from auth.refresh_tokens r
    where r.user_id = any (array(select x::text from unnest(v_ids) as x));
    delete from auth.users u where u.id = any (v_ids);
    raise notice 'Purgados % usuarios fantasma para yatu@yatu.com: %', cardinality(v_ids), v_ids;
  else
    raise notice 'No había filas fantasma para yatu@yatu.com';
  end if;
end $$;
