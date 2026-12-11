-- =============================================================================
-- Migration: 20261211130000_admin_vendor_branch_onboarding_rpc.sql
-- Purpose:
--   1. Align public.branch_subscriptions with explicit payment_source tracking
--      ('manual_offline' vs 'stripe') for Superadmin offline plan assignments.
--   2. Expand public.admin_action_logs CHECK constraints to support
--      target_type = 'organization' and action = 'vendor_branch_create'.
--   3. Create atomic transactional RPC public.admin_create_vendor_and_branch()
--      so Superadmins can create a Vendor + First Branch + Manual Plan in one
--      ACID transaction without Stripe checkout.
--   4. Re-assert strict platform-admin-only RLS on branch_subscriptions and
--      admin_action_logs.
-- Safety: Strictly additive & idempotent. Preserves all existing data & FKs.
-- =============================================================================

-- 1. Ensure branches & vehicles soft-delete alignment (idempotent safeguard)
ALTER TYPE public.approval_status ADD VALUE IF NOT EXISTS 'deleted';

ALTER TABLE public.branches
  ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ NULL;

ALTER TABLE public.vehicles
  ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ NULL;

-- 2. Track payment source on public.branch_subscriptions ('manual_offline' vs 'stripe')
ALTER TABLE public.branch_subscriptions
  ADD COLUMN IF NOT EXISTS payment_source TEXT NOT NULL DEFAULT 'manual_offline';

ALTER TABLE public.branch_subscriptions
  DROP CONSTRAINT IF EXISTS branch_subscriptions_payment_source_check;

ALTER TABLE public.branch_subscriptions
  ADD CONSTRAINT branch_subscriptions_payment_source_check
  CHECK (payment_source IN ('manual_offline', 'stripe'));

-- 3. Expand public.admin_action_logs constraints for organization onboarding logs
ALTER TABLE public.admin_action_logs
  DROP CONSTRAINT IF EXISTS admin_action_logs_target_type_check;

ALTER TABLE public.admin_action_logs
  ADD CONSTRAINT admin_action_logs_target_type_check
  CHECK (target_type IN ('branch', 'vehicle', 'organization'));

ALTER TABLE public.admin_action_logs
  DROP CONSTRAINT IF EXISTS admin_action_logs_action_check;

ALTER TABLE public.admin_action_logs
  ADD CONSTRAINT admin_action_logs_action_check
  CHECK (action IN ('status_change', 'delete', 'plan_assign', 'vendor_branch_create'));

-- 4. Re-assert strict RLS: ONLY platform admins can INSERT/UPDATE/DELETE
ALTER TABLE public.branch_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admins manage branch subscriptions" ON public.branch_subscriptions;
CREATE POLICY "admins manage branch subscriptions"
  ON public.branch_subscriptions
  FOR ALL
  USING (app_private.is_platform_admin())
  WITH CHECK (app_private.is_platform_admin());

ALTER TABLE public.admin_action_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admins read admin action logs" ON public.admin_action_logs;
CREATE POLICY "admins read admin action logs"
  ON public.admin_action_logs
  FOR SELECT
  USING (app_private.is_platform_admin());

DROP POLICY IF EXISTS "admins insert admin action logs" ON public.admin_action_logs;
CREATE POLICY "admins insert admin action logs"
  ON public.admin_action_logs
  FOR INSERT
  WITH CHECK (app_private.is_platform_admin());

-- 5. Transactional Superadmin RPC: Vendor + First Branch + Manual Plan in one ACID unit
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
  -- Enforce platform admin check when called outside service_role
  IF COALESCE(auth.role(), '') <> 'service_role'
     AND session_user NOT IN ('postgres', 'service_role')
     AND NOT app_private.is_platform_admin() THEN
    RAISE EXCEPTION 'Unauthorized: platform admin privileges required';
  END IF;

  -- Validate plan dynamically from public.plans
  SELECT name INTO v_plan_name
  FROM public.plans
  WHERE code = p_plan_code;

  IF v_plan_name IS NULL THEN
    RAISE EXCEPTION 'Plan "%" does not exist in public.plans', p_plan_code;
  END IF;

  -- 1. Create organization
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

  -- 2. Create first branch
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

  -- 3. Assign manual/offline plan directly to branch (bypasses Stripe checkout)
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

  -- 4. Record structured audit trail in public.admin_action_logs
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
