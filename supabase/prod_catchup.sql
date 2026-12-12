-- Idempotent Production Catch-Up Script (Migrations 20261211100000 through 20261211170000)
-- Safe to re-run against a partially migrated database; preserves all existing data.

ALTER TYPE public.approval_status ADD VALUE IF NOT EXISTS 'deleted';

BEGIN;

-- ===== 20261211100000: branch suburb, postcode, coordinates & service areas =====
ALTER TABLE public.branches
  ADD COLUMN IF NOT EXISTS suburb TEXT,
  ADD COLUMN IF NOT EXISTS postcode TEXT,
  ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS service_suburbs TEXT[] NOT NULL DEFAULT '{}'::text[];

ALTER TABLE public.branches
  DROP CONSTRAINT IF EXISTS branches_postcode_au_format_check;

ALTER TABLE public.branches
  ADD CONSTRAINT branches_postcode_au_format_check
  CHECK (postcode IS NULL OR postcode ~ '^[0-9]{4}$');

CREATE TABLE IF NOT EXISTS public.branch_service_areas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  suburb TEXT NOT NULL,
  suburb_normalized TEXT GENERATED ALWAYS AS (lower(trim(suburb))) STORED,
  state TEXT NOT NULL,
  postcode TEXT CHECK (postcode IS NULL OR postcode ~ '^[0-9]{4}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT branch_service_areas_unique_branch_suburb UNIQUE (branch_id, suburb_normalized, state)
);

CREATE INDEX IF NOT EXISTS idx_branches_suburb_lower
  ON public.branches (lower(suburb))
  WHERE suburb IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_branches_postcode
  ON public.branches (postcode)
  WHERE postcode IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_branches_state_upper
  ON public.branches (upper(state));

CREATE INDEX IF NOT EXISTS idx_branches_service_suburbs_gin
  ON public.branches USING gin (service_suburbs);

CREATE INDEX IF NOT EXISTS idx_branch_service_areas_branch
  ON public.branch_service_areas (branch_id);

CREATE INDEX IF NOT EXISTS idx_branch_service_areas_suburb_state
  ON public.branch_service_areas (suburb_normalized, upper(state));

CREATE INDEX IF NOT EXISTS idx_branch_service_areas_postcode
  ON public.branch_service_areas (postcode)
  WHERE postcode IS NOT NULL;

ALTER TABLE public.branch_service_areas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "public reads approved branch service areas" ON public.branch_service_areas;
CREATE POLICY "public reads approved branch service areas"
  ON public.branch_service_areas
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.branches b
      WHERE b.id = branch_service_areas.branch_id
        AND b.status = 'approved'
    )
  );

DROP POLICY IF EXISTS "org members manage own branch service areas" ON public.branch_service_areas;
CREATE POLICY "org members manage own branch service areas"
  ON public.branch_service_areas
  FOR ALL
  TO authenticated
  USING (
    app_private.is_platform_admin()
    OR EXISTS (
      SELECT 1
      FROM public.branches b
      WHERE b.id = branch_service_areas.branch_id
        AND app_private.is_org_member(b.organization_id)
    )
  )
  WITH CHECK (
    app_private.is_platform_admin()
    OR EXISTS (
      SELECT 1
      FROM public.branches b
      WHERE b.id = branch_service_areas.branch_id
        AND app_private.is_org_member(b.organization_id)
    )
  );

COMMENT ON TABLE public.branch_service_areas IS
  'Authoritative list of suburbs served by each vendor branch for vehicle search and location visibility.';
COMMENT ON COLUMN public.branches.service_suburbs IS
  'Denormalized display list of service-area suburbs synchronized with public.branch_service_areas.';

-- ===== 20261211110000: admin lead shares =====
ALTER TABLE public.lead_vendor_assignments
  ADD COLUMN IF NOT EXISTS assignment_source TEXT NOT NULL DEFAULT 'location_match';

ALTER TABLE public.lead_vendor_assignments
  DROP CONSTRAINT IF EXISTS lead_vendor_assignments_source_check;

ALTER TABLE public.lead_vendor_assignments
  ADD CONSTRAINT lead_vendor_assignments_source_check
  CHECK (assignment_source IN ('primary', 'location_match', 'admin_share'));

CREATE TABLE IF NOT EXISTS public.lead_shares (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id UUID NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  source_organization_id UUID REFERENCES public.organizations(id) ON DELETE SET NULL,
  recipient_organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  shared_by_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  shared_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  status TEXT NOT NULL DEFAULT 'shared' CHECK (status IN ('shared', 'viewed', 'contacted', 'converted', 'closed', 'revoked')),
  notes TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_lead_shares_unique_active_recipient
  ON public.lead_shares (lead_id, recipient_organization_id)
  WHERE status <> 'revoked';

CREATE INDEX IF NOT EXISTS idx_lead_shares_lead_shared_at
  ON public.lead_shares (lead_id, shared_at DESC);

CREATE INDEX IF NOT EXISTS idx_lead_shares_recipient_shared_at
  ON public.lead_shares (recipient_organization_id, shared_at DESC)
  WHERE status <> 'revoked';

CREATE INDEX IF NOT EXISTS idx_lead_shares_shared_by
  ON public.lead_shares (shared_by_user_id, shared_at DESC);

ALTER TABLE public.lead_shares ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admins and recipient orgs read lead shares" ON public.lead_shares;
CREATE POLICY "admins and recipient orgs read lead shares"
  ON public.lead_shares
  FOR SELECT
  TO authenticated
  USING (
    app_private.is_platform_admin()
    OR (
      status <> 'revoked'
      AND app_private.is_org_member(recipient_organization_id)
    )
  );

DROP POLICY IF EXISTS "admins manage lead shares" ON public.lead_shares;
CREATE POLICY "admins manage lead shares"
  ON public.lead_shares
  FOR ALL
  TO authenticated
  USING (app_private.is_platform_admin())
  WITH CHECK (app_private.is_platform_admin());

DROP POLICY IF EXISTS "members read own leads" ON public.leads;
CREATE POLICY "members read own leads" ON public.leads
  FOR SELECT USING (
    customer_user_id = auth.uid()
    OR lower(customer_email) = (SELECT lower(email) FROM public.profiles WHERE id = auth.uid())
    OR app_private.is_org_member(vendor_id)
    OR app_private.is_platform_admin()
    OR EXISTS (
      SELECT 1 FROM public.lead_vendor_assignments lva
      WHERE lva.lead_id = leads.id
        AND app_private.is_org_member(lva.organization_id)
    )
    OR EXISTS (
      SELECT 1 FROM public.lead_shares ls
      WHERE ls.lead_id = leads.id
        AND ls.status <> 'revoked'
        AND app_private.is_org_member(ls.recipient_organization_id)
    )
  );

DROP POLICY IF EXISTS "users can read messages for their leads" ON public.messages;
CREATE POLICY "users can read messages for their leads"
ON public.messages
FOR SELECT
TO public
USING (
  EXISTS (
    SELECT 1 FROM public.leads l
    WHERE l.id = messages.lead_id
      AND (
        l.customer_user_id = auth.uid()
        OR lower(l.customer_email) = (SELECT lower(profiles.email) FROM public.profiles WHERE profiles.id = auth.uid())
        OR app_private.is_org_member(l.vendor_id)
        OR EXISTS (
          SELECT 1 FROM public.lead_vendor_assignments lva
          WHERE lva.lead_id = l.id
            AND app_private.is_org_member(lva.organization_id)
        )
        OR EXISTS (
          SELECT 1 FROM public.lead_shares ls
          WHERE ls.lead_id = l.id
            AND ls.status <> 'revoked'
            AND app_private.is_org_member(ls.recipient_organization_id)
        )
        OR app_private.is_platform_admin()
      )
  )
);

DROP POLICY IF EXISTS "users can insert messages for their leads" ON public.messages;
CREATE POLICY "users can insert messages for their leads"
ON public.messages
FOR INSERT
TO public
WITH CHECK (
  sender_user_id = auth.uid()
  AND EXISTS (
    SELECT 1 FROM public.leads l
    WHERE l.id = messages.lead_id
      AND (
        l.customer_user_id = auth.uid()
        OR lower(l.customer_email) = (SELECT lower(profiles.email) FROM public.profiles WHERE profiles.id = auth.uid())
        OR app_private.is_org_member(l.vendor_id)
        OR EXISTS (
          SELECT 1 FROM public.lead_vendor_assignments lva
          WHERE lva.lead_id = l.id
            AND app_private.is_org_member(lva.organization_id)
        )
        OR EXISTS (
          SELECT 1 FROM public.lead_shares ls
          WHERE ls.lead_id = l.id
            AND ls.status <> 'revoked'
            AND app_private.is_org_member(ls.recipient_organization_id)
        )
      )
  )
);

COMMENT ON TABLE public.lead_shares IS
  'Audit trail and permission records for leads shared by platform administrators with additional eligible vendors.';

-- ===== 20261211120000: soft deletes, branch_subscriptions & admin_action_logs =====
ALTER TABLE public.branches
  ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ NULL;

CREATE INDEX IF NOT EXISTS idx_branches_status_not_deleted
  ON public.branches (status, is_deleted);

ALTER TABLE public.vehicles
  ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ NULL;

CREATE INDEX IF NOT EXISTS idx_vehicles_status_not_deleted
  ON public.vehicles (status, is_deleted);

CREATE TABLE IF NOT EXISTS public.branch_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL UNIQUE REFERENCES public.branches(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  plan_code TEXT NOT NULL REFERENCES public.plans(code) ON UPDATE CASCADE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'canceled')),
  assigned_by_admin_id UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_branch_subscriptions_org
  ON public.branch_subscriptions (organization_id, status);

CREATE INDEX IF NOT EXISTS idx_branch_subscriptions_plan
  ON public.branch_subscriptions (plan_code);

ALTER TABLE public.branch_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "org members read own branch subscriptions" ON public.branch_subscriptions;
CREATE POLICY "org members read own branch subscriptions"
  ON public.branch_subscriptions
  FOR SELECT
  USING (
    app_private.is_org_member(organization_id)
    OR app_private.is_platform_admin()
  );

CREATE TABLE IF NOT EXISTS public.admin_action_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  target_type TEXT NOT NULL CHECK (target_type IN ('branch', 'vehicle', 'organization')),
  target_id UUID NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('status_change', 'delete', 'plan_assign', 'vendor_branch_create')),
  previous_state JSONB NOT NULL DEFAULT '{}'::jsonb,
  new_state JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_action_logs_target
  ON public.admin_action_logs (target_type, target_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_action_logs_admin
  ON public.admin_action_logs (admin_user_id, created_at DESC);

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

DROP POLICY IF EXISTS "public read approved branches" ON public.branches;
CREATE POLICY "public read approved branches"
  ON public.branches
  FOR SELECT
  USING (
    (status = 'approved'::public.approval_status AND is_deleted = false)
    OR app_private.is_org_member(organization_id)
    OR app_private.is_platform_admin()
  );

DROP POLICY IF EXISTS "public read approved vehicles" ON public.vehicles;
CREATE POLICY "public read approved vehicles"
  ON public.vehicles
  FOR SELECT
  USING (
    (status = 'approved'::public.approval_status AND is_deleted = false)
    OR app_private.is_org_member(organization_id)
    OR app_private.is_platform_admin()
  );

-- ===== 20261211130000: payment_source & audit log constraints =====
ALTER TABLE public.branch_subscriptions
  ADD COLUMN IF NOT EXISTS payment_source TEXT NOT NULL DEFAULT 'manual_offline';

ALTER TABLE public.branch_subscriptions
  DROP CONSTRAINT IF EXISTS branch_subscriptions_payment_source_check;

ALTER TABLE public.branch_subscriptions
  ADD CONSTRAINT branch_subscriptions_payment_source_check
  CHECK (payment_source IN ('manual_offline', 'stripe'));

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

-- ===== 20261211140000 & 20261211150000: admin_roles (finance + super_admin) & owner-only RLS =====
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

DROP POLICY IF EXISTS "admins manage branch subscriptions" ON public.branch_subscriptions;
DROP POLICY IF EXISTS "owners manage branch subscriptions" ON public.branch_subscriptions;
CREATE POLICY "owners manage branch subscriptions"
  ON public.branch_subscriptions
  FOR ALL
  USING (app_private.is_owner_or_super_admin())
  WITH CHECK (app_private.is_owner_or_super_admin());

-- ===== 20261211160000: org payment_source, backfill branch_subscriptions & atomic RPCs =====
ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS payment_source TEXT NOT NULL DEFAULT 'stripe';

ALTER TABLE public.subscriptions
  DROP CONSTRAINT IF EXISTS subscriptions_payment_source_check;

ALTER TABLE public.subscriptions
  ADD CONSTRAINT subscriptions_payment_source_check
  CHECK (payment_source IN ('manual_offline', 'stripe'));

UPDATE public.subscriptions
SET payment_source = 'manual_offline',
    updated_at = now()
WHERE status = 'active'
  AND stripe_subscription_id IS NULL
  AND payment_source <> 'manual_offline';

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

-- ===== 20261211170000: performance composite indexes =====
CREATE INDEX IF NOT EXISTS idx_organizations_status_created_at
  ON public.organizations (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_organizations_created_at_desc
  ON public.organizations (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_branches_status_created_at
  ON public.branches (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_branches_created_at_desc
  ON public.branches (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_vehicles_status_created_at
  ON public.vehicles (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_leads_created_at_desc
  ON public.leads (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_leads_status_created_at
  ON public.leads (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_subscriptions_created_at_desc
  ON public.subscriptions (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_subscriptions_org_status
  ON public.subscriptions (organization_id, status);

CREATE INDEX IF NOT EXISTS idx_branch_subscriptions_status_branch
  ON public.branch_subscriptions (status, branch_id);

COMMIT;

-- ===== Verification =====
SELECT
  EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'branches' AND column_name = 'suburb') AS has_branches_suburb,
  EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'branches' AND column_name = 'postcode') AS has_branches_postcode,
  EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'branches' AND column_name = 'service_suburbs') AS has_branches_service_suburbs,
  EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'branches' AND column_name = 'latitude') AS has_branches_latitude,
  EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'branches' AND column_name = 'longitude') AS has_branches_longitude,
  (to_regclass('public.branch_service_areas') IS NOT NULL) AS has_branch_service_areas_table,
  EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public'
      AND t.typname = 'approval_status'
      AND e.enumlabel = 'deleted'
  ) AS has_deleted_enum_value,
  (
    SELECT COUNT(*) = 10
    FROM pg_indexes
    WHERE schemaname = 'public'
      AND indexname IN (
        'idx_organizations_status_created_at',
        'idx_organizations_created_at_desc',
        'idx_branches_status_created_at',
        'idx_branches_created_at_desc',
        'idx_vehicles_status_created_at',
        'idx_leads_created_at_desc',
        'idx_leads_status_created_at',
        'idx_subscriptions_created_at_desc',
        'idx_subscriptions_org_status',
        'idx_branch_subscriptions_status_branch'
      )
  ) AS has_all_performance_indexes,
  (SELECT COUNT(*) FROM public.organizations) AS organizations_count,
  (SELECT COUNT(*) FROM public.branches) AS branches_count,
  (SELECT COUNT(*) FROM public.vehicles) AS vehicles_count;
