-- =============================================================================
-- Rollback: rollback_20261218100000_reviews_management_and_audit.sql
-- Purpose: Safely reverts additive review management columns/policies/constraints
--          while preserving all existing public.reviews records.
-- =============================================================================

BEGIN;

DROP POLICY IF EXISTS "public read approved reviews" ON public.reviews;
CREATE POLICY "public read approved reviews" ON public.reviews
  FOR SELECT
  USING (
    status = 'approved'
    OR app_private.is_org_member(organization_id)
    OR app_private.is_platform_admin()
  );

DROP INDEX IF EXISTS public.idx_reviews_public_published;
DROP INDEX IF EXISTS public.idx_reviews_vehicle_published;
DROP INDEX IF EXISTS public.idx_reviews_status_not_deleted;

ALTER TABLE public.reviews
  DROP COLUMN IF EXISTS moderation_note,
  DROP COLUMN IF EXISTS deleted_at,
  DROP COLUMN IF EXISTS is_deleted,
  DROP COLUMN IF EXISTS updated_at,
  DROP COLUMN IF EXISTS updated_by_admin_id,
  DROP COLUMN IF EXISTS created_by_admin_id,
  DROP COLUMN IF EXISTS is_verified,
  DROP COLUMN IF EXISTS booking_reference,
  DROP COLUMN IF EXISTS review_source,
  DROP COLUMN IF EXISTS reviewed_at,
  DROP COLUMN IF EXISTS reviewer_avatar_url;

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

COMMIT;
