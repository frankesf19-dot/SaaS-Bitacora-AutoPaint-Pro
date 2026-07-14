-- =============================================================================
-- Añade el rol operativo PINTOR (pintor / igualador en piso)
-- Ejecutar en Supabase SQL Editor si el enum aún no incluye este valor.
-- =============================================================================

DO $$
BEGIN
  ALTER TYPE public.user_role ADD VALUE 'PINTOR';
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
