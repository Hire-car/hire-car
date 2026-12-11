-- =============================================================================
-- Migration: 20261211140000_admin_roles_allow_finance.sql
-- Purpose:
--   1. Allow 'finance' in public.admin_roles.role CHECK constraint (aligning
--      with the Finance role option in /admin/roles and dashboard-shell).
--   2. Update app_private.is_platform_admin() so active 'finance' admins pass
--      Supabase RLS platform-admin checks consistently.
-- Safety: Strictly additive & idempotent. Preserves all existing admin_roles rows.
-- =============================================================================

ALTER TABLE public.admin_roles
  DROP CONSTRAINT IF EXISTS admin_roles_role_check;

ALTER TABLE public.admin_roles
  ADD CONSTRAINT admin_roles_role_check
  CHECK (role = ANY (ARRAY['owner'::text, 'admin'::text, 'moderator'::text, 'support'::text, 'finance'::text]));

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
      AND role IN ('owner', 'admin', 'moderator', 'support', 'finance')
  );
$$;
