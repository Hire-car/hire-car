-- =============================================================================
-- Rollback for: 20261211120000_admin_lifecycle_plan_assignment_and_audit.sql
-- Note: PostgreSQL does not support removing an enum value directly; 'deleted'
-- on public.approval_status is harmless if unused.
-- =============================================================================

DROP POLICY IF EXISTS "public read approved branches" ON public.branches;
CREATE POLICY "public read approved branches"
  ON public.branches
  FOR SELECT
  USING (
    status = 'approved'::public.approval_status
    OR app_private.is_org_member(organization_id)
    OR app_private.is_platform_admin()
  );

DROP POLICY IF EXISTS "public read approved vehicles" ON public.vehicles;
CREATE POLICY "public read approved vehicles"
  ON public.vehicles
  FOR SELECT
  USING (
    status = 'approved'::public.approval_status
    OR app_private.is_org_member(organization_id)
    OR app_private.is_platform_admin()
  );

DROP TABLE IF EXISTS public.admin_action_logs;
DROP TABLE IF EXISTS public.branch_subscriptions;

DROP INDEX IF EXISTS public.idx_vehicles_status_not_deleted;
DROP INDEX IF EXISTS public.idx_branches_status_not_deleted;

ALTER TABLE public.vehicles
  DROP COLUMN IF EXISTS deleted_at,
  DROP COLUMN IF EXISTS is_deleted;

ALTER TABLE public.branches
  DROP COLUMN IF EXISTS deleted_at,
  DROP COLUMN IF EXISTS is_deleted;
