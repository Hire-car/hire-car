-- =============================================================================
-- Migration: 20261211160000_backfill_branch_subscriptions_from_org.sql
-- Purpose:
--   1. Add payment_source ('manual_offline' | 'stripe') to public.subscriptions
--      and mark active org rows without stripe_subscription_id as 'manual_offline'.
--   2. Idempotently backfill public.branch_subscriptions from active
--      public.subscriptions for any non-deleted branch missing a branch row,
--      using ON CONFLICT (branch_id) DO NOTHING so branch-level overrides are
--      never overwritten.
--   3. Create atomic transactional RPC public.admin_assign_branch_plan() and
--      update public.admin_create_vendor_and_branch() so manual admin plan
--      assignment mirrors to BOTH branch_subscriptions and subscriptions
--      (preserving Stripe-managed org rows when payment_source = 'stripe' and
--      stripe_subscription_id IS NOT NULL) and writes both branch & org audit logs.
-- Safety: Strictly additive & idempotent. Preserves all existing records & FKs.
-- =============================================================================

-- 1. Track payment_source on public.subscriptions ('stripe' vs 'manual_offline')
ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS payment_source TEXT NOT NULL DEFAULT 'stripe';

ALTER TABLE public.subscriptions
  DROP CONSTRAINT IF EXISTS subscriptions_payment_source_check;

ALTER TABLE public.subscriptions
  ADD CONSTRAINT subscriptions_payment_source_check
  CHECK (payment_source IN ('manual_offline', 'stripe'));

-- Preserve existing manual/offline active org rows that have no Stripe subscription ID
UPDATE public.subscriptions
SET payment_source = 'manual_offline',
    updated_at = now()
WHERE status = 'active'
  AND stripe_subscription_id IS NULL
  AND payment_source <> 'manual_offline';

-- 2. Backfill branch_subscriptions from active org-level subscriptions (idempotent)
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
SELECT
  b.id AS branch_id,
  s.organization_id,
  s.plan_code,
  'active' AS status,
  'manual_offline' AS payment_source,
  NULL AS assigned_by_admin_id,
  now() AS created_at,
  now() AS updated_at
FROM public.subscriptions s
JOIN public.branches b
  ON b.organization_id = s.organization_id
WHERE s.status = 'active'
  AND COALESCE(b.is_deleted, false) = false
  AND b.status::text <> 'deleted'
ON CONFLICT (branch_id) DO NOTHING;

-- 3. Atomic Owner/Super-Admin RPC: dual-write branch_subscriptions + subscriptions + dual audit log
CREATE OR REPLACE FUNCTION public.admin_assign_branch_plan(
  p_admin_user_id UUID,
  p_branch_id UUID,
  p_plan_code TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app_private
AS $$
DECLARE
  v_plan_name TEXT;
  v_branch_name TEXT;
  v_branch_status TEXT;
  v_org_id UUID;
  v_prev_branch_plan TEXT;
  v_prev_branch_status TEXT;
  v_prev_org_plan TEXT;
  v_prev_org_status TEXT;
  v_prev_org_payment_source TEXT;
  v_prev_org_stripe_id TEXT;
  v_is_stripe_managed BOOLEAN := false;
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

  SELECT organization_id, name, status::text
  INTO v_org_id, v_branch_name, v_branch_status
  FROM public.branches
  WHERE id = p_branch_id;

  IF v_org_id IS NULL THEN
    RAISE EXCEPTION 'Branch "%" not found', p_branch_id;
  END IF;

  IF v_branch_status IN ('deleted', 'archived') THEN
    RAISE EXCEPTION 'Cannot assign a plan to a deleted branch';
  END IF;

  SELECT plan_code, status
  INTO v_prev_branch_plan, v_prev_branch_status
  FROM public.branch_subscriptions
  WHERE branch_id = p_branch_id;

  SELECT plan_code, status::text, payment_source, stripe_subscription_id
  INTO v_prev_org_plan, v_prev_org_status, v_prev_org_payment_source, v_prev_org_stripe_id
  FROM public.subscriptions
  WHERE organization_id = v_org_id;

  v_is_stripe_managed := (
    v_prev_org_stripe_id IS NOT NULL
    AND COALESCE(v_prev_org_payment_source, 'stripe') = 'stripe'
  );

  -- Upsert branch_subscriptions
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
    p_branch_id,
    v_org_id,
    p_plan_code,
    'active',
    'manual_offline',
    p_admin_user_id,
    v_now,
    v_now
  )
  ON CONFLICT (branch_id) DO UPDATE
    SET organization_id = EXCLUDED.organization_id,
        plan_code = EXCLUDED.plan_code,
        status = 'active',
        payment_source = 'manual_offline',
        assigned_by_admin_id = EXCLUDED.assigned_by_admin_id,
        updated_at = v_now;

  -- Mirror to organization-level public.subscriptions unless Stripe-managed
  IF NOT v_is_stripe_managed THEN
    INSERT INTO public.subscriptions (
      organization_id,
      plan_code,
      status,
      payment_source,
      created_at,
      updated_at
    )
    VALUES (
      v_org_id,
      p_plan_code,
      'active',
      'manual_offline',
      v_now,
      v_now
    )
    ON CONFLICT (organization_id) DO UPDATE
      SET plan_code = EXCLUDED.plan_code,
          status = 'active',
          payment_source = 'manual_offline',
          updated_at = v_now;
  END IF;

  -- Record branch-level and organization-level audit entries
  INSERT INTO public.admin_action_logs (
    admin_user_id,
    target_type,
    target_id,
    action,
    previous_state,
    new_state,
    created_at
  )
  VALUES
    (
      p_admin_user_id,
      'branch',
      p_branch_id,
      'plan_assign',
      jsonb_build_object(
        'plan_code', v_prev_branch_plan,
        'status', v_prev_branch_status
      ),
      jsonb_build_object(
        'plan_code', p_plan_code,
        'plan_name', v_plan_name,
        'status', 'active',
        'payment_source', 'manual_offline',
        'branch_name', v_branch_name
      ),
      v_now
    ),
    (
      p_admin_user_id,
      'organization',
      v_org_id,
      'plan_assign',
      jsonb_build_object(
        'plan_code', v_prev_org_plan,
        'status', v_prev_org_status,
        'payment_source', v_prev_org_payment_source
      ),
      jsonb_build_object(
        'plan_code', CASE WHEN v_is_stripe_managed THEN v_prev_org_plan ELSE p_plan_code END,
        'plan_name', v_plan_name,
        'status', CASE WHEN v_is_stripe_managed THEN v_prev_org_status ELSE 'active' END,
        'mirrored', NOT v_is_stripe_managed,
        'stripe_preserved', v_is_stripe_managed,
        'branch_id', p_branch_id
      ),
      v_now
    );

  RETURN jsonb_build_object(
    'branch_id', p_branch_id,
    'organization_id', v_org_id,
    'plan_code', p_plan_code,
    'plan_name', v_plan_name,
    'payment_source', 'manual_offline',
    'org_mirrored', NOT v_is_stripe_managed,
    'stripe_preserved', v_is_stripe_managed
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_assign_branch_plan(UUID, UUID, TEXT)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.admin_assign_branch_plan(UUID, UUID, TEXT)
  TO service_role;

-- 4. Update onboarding RPC to also populate org-level public.subscriptions atomically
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

  INSERT INTO public.subscriptions (
    organization_id,
    plan_code,
    status,
    payment_source,
    created_at,
    updated_at
  )
  VALUES (
    v_org_id,
    p_plan_code,
    'active',
    'manual_offline',
    v_now,
    v_now
  )
  ON CONFLICT (organization_id) DO UPDATE
    SET plan_code = EXCLUDED.plan_code,
        status = 'active',
        payment_source = 'manual_offline',
        updated_at = v_now;

  INSERT INTO public.admin_action_logs (
    admin_user_id,
    target_type,
    target_id,
    action,
    previous_state,
    new_state,
    created_at
  )
  VALUES
    (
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
    ),
    (
      p_admin_user_id,
      'branch',
      v_branch_id,
      'plan_assign',
      '{}'::jsonb,
      jsonb_build_object(
        'plan_code', p_plan_code,
        'plan_name', v_plan_name,
        'status', 'active',
        'payment_source', 'manual_offline',
        'branch_name', p_branch_name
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
