-- =============================================================================
-- Migration: 20261218150000_optional_abn_and_listing_defaults.sql
-- Purpose:
--   1. Make public.organizations.abn optional (NULL allowed; when non-empty,
--      still validated as 11 numeric digits) so vendor creation never fails or
--      suspends an account when ABN is omitted.
--   2. Update app_private.create_vendor_onboarding() and
--      public.admin_create_vendor_and_branch() to normalize blank ABN to NULL
--      and keep owner/super_admin RBAC intact.
-- Safety:
--   Strictly additive & idempotent. Does NOT drop tables, columns, or rows.
--   Does NOT modify existing vendor/vehicle records.
-- =============================================================================

BEGIN;

-- 1. Allow NULL/blank ABN on public.organizations while keeping 11-digit check when provided
ALTER TABLE public.organizations
  ALTER COLUMN abn DROP NOT NULL;

ALTER TABLE public.organizations
  DROP CONSTRAINT IF EXISTS organizations_abn_check;

ALTER TABLE public.organizations
  ADD CONSTRAINT organizations_abn_check
  CHECK (abn IS NULL OR abn = '' OR abn ~ '^[0-9]{11}$');

-- 2. Update vendor onboarding RPC to accept NULL/blank ABN cleanly
CREATE OR REPLACE FUNCTION app_private.create_vendor_onboarding(
  p_user_id uuid,
  p_full_name text,
  p_email text,
  p_phone text,
  p_business_name text,
  p_slug text,
  p_abn text,
  p_website text,
  p_address text,
  p_city text,
  p_state text,
  p_branch_slug text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
declare
  v_organization_id uuid;
  v_clean_abn text := NULLIF(TRIM(COALESCE(p_abn, '')), '');
begin
  -- Create organization (approved by default; admin can moderate manually)
  insert into public.organizations (name, slug, abn, billing_email, website, phone, address, status)
  values (p_business_name, p_slug, v_clean_abn, p_email, NULLIF(TRIM(COALESCE(p_website, '')), ''), p_phone, p_address, 'approved')
  returning id into v_organization_id;

  -- Create organization member
  insert into public.organization_members (organization_id, user_id, role)
  values (v_organization_id, p_user_id, 'owner');

  -- Create initial branch
  insert into public.branches (organization_id, name, slug, city, state, address, phone, status)
  values (v_organization_id, p_city || ' branch', p_branch_slug, p_city, p_state, p_address, p_phone, 'approved');

  -- Record legal acceptance
  insert into public.legal_acceptances (organization_id, user_id, document_slug, version)
  values (v_organization_id, p_user_id, 'vendor-agreement', 'vendor-agreement-v1');

  -- Log audit event
  insert into public.audit_logs (actor_user_id, action, resource_type, resource_id, metadata)
  values (p_user_id, 'vendor_onboarding_submitted', 'organization', v_organization_id, jsonb_build_object('source', 'vendor_onboarding_atomic'));

  return v_organization_id;
exception when others then
  raise exception 'Failed to create vendor onboarding: %', sqlerrm;
end;
$$;

-- 3. Update owner/super_admin atomic vendor+branch RPC to normalize optional ABN to NULL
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
  v_clean_abn TEXT := NULLIF(TRIM(COALESCE(p_org_abn, '')), '');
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
    v_clean_abn,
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

COMMIT;
