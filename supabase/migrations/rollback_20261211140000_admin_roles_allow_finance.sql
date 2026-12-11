-- =============================================================================
-- Rollback: rollback_20261211140000_admin_roles_allow_finance.sql
-- Purpose: Reverses 20261211140000_admin_roles_allow_finance.sql.
-- Note: Reassign any existing 'finance' rows in public.admin_roles before running.
-- =============================================================================

UPDATE public.admin_roles
SET role = 'support'
WHERE role = 'finance';

ALTER TABLE public.admin_roles
  DROP CONSTRAINT IF EXISTS admin_roles_role_check;

ALTER TABLE public.admin_roles
  ADD CONSTRAINT admin_roles_role_check
  CHECK (role = ANY (ARRAY['owner'::text, 'admin'::text, 'moderator'::text, 'support'::text]));

CREATE OR REPLACE FUNCTION app_private.is_platform_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_roles
    WHERE user_id = auth.uid()
      AND active = true
      AND role IN ('owner', 'admin', 'moderator', 'support')
  );
$$;
