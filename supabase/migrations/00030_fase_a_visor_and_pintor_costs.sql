-- =============================================================================
-- Fase A · Paso 1/2: agregar enum VISOR
-- Ejecutar SOLO esto primero. Luego ejecutar 00031_...
-- =============================================================================

DO $$
BEGIN
  ALTER TYPE public.user_role ADD VALUE 'VISOR';
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
