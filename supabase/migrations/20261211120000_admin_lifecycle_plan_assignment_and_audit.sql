-- =============================================================================
-- Migration: 20261211120000_admin_lifecycle_plan_assignment_and_audit.sql
-- Purpose:
--   1. Extend public.approval_status enum with 'deleted' for consistent soft-delete
--      lifecycle states across branches and vehicles.
--   2. Add additive soft-delete columns (is_deleted, deleted_at) to public.branches
--      and public.vehicles to preserve historical bookings/leads FK integrity.
--   3. Create public.branch_subscriptions to dynamically link branches to public.plans.
--   4. Create immutable public.admin_action_logs table for superadmin auditability.
--   5. Enforce strict RLS policies so ONLY platform admins can modify lifecycle/plans
--      and soft-deleted/non-approved items are hidden from public reads.
-- Safety: Strictly additive & idempotent. Preserves all existing records & FKs.
-- =============================================================================

-- 1. Extend approval_status enum with 'deleted' (safe & idempotent)
ALTER TYPE public.approval_status ADD VALUE IF NOT EXISTS 'deleted';

-- 2. Add soft-delete columns to public.branches
ALTER TABLE public.branches
  ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ NULL;

CREATE INDEX IF NOT EXISTS idx_branches_status_not_deleted
  ON public.branches (status, is_deleted);

-- 3. Add soft-delete columns to public.vehicles
ALTER TABLE public.vehicles
  ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ NULL;

CREATE INDEX IF NOT EXISTS idx_vehicles_status_not_deleted
  ON public.vehicles (status, is_deleted);

-- 4. Create public.branch_subscriptions (dynamic plan assignment per branch)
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

DROP POLICY IF EXISTS "admins manage branch subscriptions" ON public.branch_subscriptions;
CREATE POLICY "admins manage branch subscriptions"
  ON public.branch_subscriptions
  FOR ALL
  USING (app_private.is_platform_admin())
  WITH CHECK (app_private.is_platform_admin());

-- 5. Create public.admin_action_logs (strictly admin-only audit log)
CREATE TABLE IF NOT EXISTS public.admin_action_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  target_type TEXT NOT NULL CHECK (target_type IN ('branch', 'vehicle')),
  target_id UUID NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('status_change', 'delete', 'plan_assign')),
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

-- 6. Tighten public read RLS policies on branches and vehicles to explicitly exclude soft-deleted rows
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
