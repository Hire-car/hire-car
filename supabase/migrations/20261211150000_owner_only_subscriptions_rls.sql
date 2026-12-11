-- =============================================================================
-- Migration: 20261211150000_owner_only_subscriptions_rls.sql
-- Purpose:
--   1. Allow 'super_admin' in public.admin_roles.role CHECK constraint alongside
--      'owner', 'admin', 'moderator', 'support', 'finance'.
--   2. Add app_private.is_owner_or_super_admin() enforcing active role IN
--      ('owner', 'super_admin') from public.admin_roles.
--   3. Tighten public.branch_subscriptions write RLS policy and
--      public.admin_create_vendor_and_branch() non-service-role check to
--      app_private.is_owner_or_super_admin().
-- Safety: Strictly additive & idempotent. Preserves all existing records & FKs.
-- =============================================================================

ALTER TABLE public.admin_roles
  DROP CONSTRAINT IF EXISTS admin_roles_role_check;

ALTER TABLE public.admin_roles
  ADD CONSTRAINT admin_roles_role_check
  CHECK (role = ANY (ARRAY['owner'::text, 'super_admin'::text, 'admin'::text, 'moderator'::text, 'support'::text, 'finance'::text]));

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
      AND role IN ('owner', 'super_admin', 'admin', 'moderator', 'support', 'finance')
  );
$$;

CREATE OR REPLACE FUNCTION app_private.is_owner_or_super_admin()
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
      AND role IN ('owner', 'super_admin')
  );
$$;

-- Tighten branch_subscriptions writes to Owner / Super Admin only
ALTER TABLE public.branch_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admins manage branch subscriptions" ON public.branch_subscriptions;
DROP POLICY IF EXISTS "owners manage branch subscriptions" ON public.branch_subscriptions;
CREATE POLICY "owners manage branch subscriptions"
  ON public.branch_subscriptions
  FOR ALL
  USING (app_private.is_owner_or_super_admin())
  WITH CHECK (app_private.is_owner_or_super_admin());

-- Tighten RPC non-service-role guard to Owner / Super Admin only
CREATE OR REPLACE FUNCTION public.admin_create_vendor_and_branch(
  p_admin_user_id UUID,
  p_org_name TEXT,
  p_org_slug TEXT,
  p_org_abn TEXT,
  p_org_billing_email TEXT,
  p_branch_name TEXT,
  p_branch_slug TEXT,
  p_branch_city TEXT,
  p_branch_state TEXT,
  p_branch_address TEXT,
  p_plan_code TEXT,
  p_org_phone TEXT DEFAULT NULL,
  p_org_status public.approval_status DEFAULT 'approved',
  p_branch_phone TEXT DEFAULT NULL,
  p_branch_status public.approval_status DEFAULT 'approved'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app_private
AS $$
DECLARE
  v_plan_name TEXT;
  v_org_id UUID;
  v_branch_id UUID;
  v_sub_id UUID;
  v_now TIMESTAMPTZ := now();
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role'
     AND session_user NOT IN ('postgres', 'service_role')
     AND NOT app_private.is_owner_or_super_admin() THEN
    RAISE EXCEPTION 'Unauthorized: owner or super_admin privileges required';
  END IF;

  SELECT name INTO v_plan_name
  FROM public.plans
  WHERE code = p_plan_code;

  IF v_plan_name IS NULL THEN
    RAISE EXCEPTION 'Plan "%" does not exist in public.plans', p_plan_code;
  END IF;

  INSERT INTO public.organizations (
    name,
    slug,
    abn,
    billing_email,
    phone,
    address,
    status,
    verified_at,
    created_at,
    updated_at
  )
  VALUES (
    p_org_name,
    p_org_slug,
    p_org_abn,
    p_org_billing_email,
    NULLIF(TRIM(COALESCE(p_org_phone, '')), ''),
    p_branch_address,
    p_org_status,
    CASE WHEN p_org_status = 'approved' THEN v_now ELSE NULL END,
    v_now,
    v_now
  )
  RETURNING id INTO v_org_id;

  INSERT INTO public.branches (
    organization_id,
    name,
    slug,
    city,
    state,
    address,
    phone,
    status,
    is_deleted,
    deleted_at,
    created_at,
    updated_at
  )
  VALUES (
    v_org_id,
    p_branch_name,
    p_branch_slug,
    p_branch_city,
    p_branch_state,
    p_branch_address,
    NULLIF(TRIM(COALESCE(p_branch_phone, p_org_phone, '')), ''),
    p_branch_status,
    false,
    NULL,
    v_now,
    v_now
  )
  RETURNING id INTO v_branch_id;

  INSERT INTO public.branch_subscriptions (
    branch_id,
    organization_id,
    plan_code,
    status,
    payment_source,
    assigned_by_admin_id,
    created_at,
    updated_at
  )
  VALUES (
    v_branch_id,
    v_org_id,
    p_plan_code,
    'active',
    'manual_offline',
    p_admin_user_id,
    v_now,
    v_now
  )
  RETURNING id INTO v_sub_id;

  INSERT INTO public.admin_action_logs (
    admin_user_id,
    target_type,
    target_id,
    action,
    previous_state,
    new_state,
    created_at
  )
  VALUES (
    p_admin_user_id,
    'organization',
    v_org_id,
    'vendor_branch_create',
    '{}'::jsonb,
    jsonb_build_object(
      'organization_id', v_org_id,
      'organization_name', p_org_name,
      'organization_slug', p_org_slug,
      'organization_status', p_org_status,
      'branch_id', v_branch_id,
      'branch_name', p_branch_name,
      'branch_status', p_branch_status,
      'plan_code', p_plan_code,
      'plan_name', v_plan_name,
      'payment_source', 'manual_offline'
    ),
    v_now
  );

  RETURN jsonb_build_object(
    'organization_id', v_org_id,
    'organization_slug', p_org_slug,
    'branch_id', v_branch_id,
    'branch_subscription_id', v_sub_id,
    'plan_code', p_plan_code,
    'plan_name', v_plan_name,
    'payment_source', 'manual_offline'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_create_vendor_and_branch(
  UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, public.approval_status, TEXT, public.approval_status
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.admin_create_vendor_and_branch(
  UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, public.approval_status, TEXT, public.approval_status
) TO service_role;
