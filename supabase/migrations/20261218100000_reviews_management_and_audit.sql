-- =============================================================================
-- Migration: 20261218100000_reviews_management_and_audit.sql
-- Purpose:
--   1. Extend public.reviews with additive management, verification, attribution,
--      soft-delete, and private moderation metadata columns.
--   2. Backfill reviewed_at and truthful is_verified flags for existing rows.
--   3. Harden public.reviews RLS so soft-deleted reviews are hidden publicly.
--   4. Expand public.admin_action_logs CHECK constraints for review audit trails.
-- Safety: Strictly additive & idempotent. Zero data loss.
-- =============================================================================

ALTER TYPE public.approval_status ADD VALUE IF NOT EXISTS 'deleted';

BEGIN;

ALTER TABLE public.reviews
  ADD COLUMN IF NOT EXISTS reviewer_avatar_url TEXT NULL,
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS review_source TEXT NOT NULL DEFAULT 'customer_web',
  ADD COLUMN IF NOT EXISTS booking_reference TEXT NULL,
  ADD COLUMN IF NOT EXISTS is_verified BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS created_by_admin_id UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS updated_by_admin_id UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS moderation_note TEXT NULL;

UPDATE public.reviews
SET
  reviewed_at = COALESCE(reviewed_at, created_at),
  is_verified = CASE WHEN lead_id IS NOT NULL THEN true ELSE is_verified END
WHERE reviewed_at IS NULL OR (lead_id IS NOT NULL AND is_verified = false);

CREATE INDEX IF NOT EXISTS idx_reviews_public_published
  ON public.reviews (organization_id, status, is_deleted, reviewed_at DESC);

CREATE INDEX IF NOT EXISTS idx_reviews_vehicle_published
  ON public.reviews (vehicle_id, status, is_deleted)
  WHERE vehicle_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_reviews_status_not_deleted
  ON public.reviews (status, is_deleted, created_at DESC);

ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "public read approved reviews" ON public.reviews;
CREATE POLICY "public read approved reviews" ON public.reviews
  FOR SELECT
  USING (
    (status = 'approved' AND is_deleted = false)
    OR app_private.is_org_member(organization_id)
    OR app_private.is_platform_admin()
  );

ALTER TABLE public.admin_action_logs
  DROP CONSTRAINT IF EXISTS admin_action_logs_target_type_check;
ALTER TABLE public.admin_action_logs
  ADD CONSTRAINT admin_action_logs_target_type_check
  CHECK (target_type IN ('branch', 'vehicle', 'organization', 'review'));

ALTER TABLE public.admin_action_logs
  DROP CONSTRAINT IF EXISTS admin_action_logs_action_check;
ALTER TABLE public.admin_action_logs
  ADD CONSTRAINT admin_action_logs_action_check
  CHECK (action IN (
    'status_change',
    'delete',
    'plan_assign',
    'vendor_branch_create',
    'review_create',
    'review_edit',
    'review_publish',
    'review_unpublish',
    'review_delete',
    'review_restore'
  ));

COMMIT;
