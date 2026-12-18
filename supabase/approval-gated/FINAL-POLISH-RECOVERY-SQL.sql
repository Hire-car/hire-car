-- =============================================================================
-- APPROVAL-GATED PRODUCTION RECOVERY SQL — DO NOT AUTO-RUN
-- Branch: feature/final-polish-logo-cards-listing
-- Purpose:
--   1. STEP A (READ-ONLY): Preview any existing vehicles wrongly auto-suspended
--      by AI moderation on approved vendors/branches.
--   2. STEP B (COMMENTED / APPROVAL-GATED): Re-activate ONLY AI auto-suspended
--      listings after reviewing Step A output. Never touches manually suspended
--      or soft-deleted vehicles.
--   3. For making ABN optional on production, apply:
--      supabase/migrations/20261218150000_optional_abn_and_listing_defaults.sql
-- =============================================================================

-- =============================================================================
-- STEP A — READ-ONLY PREVIEW (safe to execute in Production SQL Editor)
-- =============================================================================
SELECT
  v.id,
  v.slug,
  v.title,
  v.status,
  v.created_at,
  v.updated_at,
  o.name AS vendor_name,
  o.status AS vendor_status,
  b.name AS branch_name,
  b.status AS branch_status,
  ff.reason AS latest_fraud_flag_reason
FROM public.vehicles v
JOIN public.organizations o ON o.id = v.organization_id
JOIN public.branches b ON b.id = v.branch_id
LEFT JOIN LATERAL (
  SELECT reason
  FROM public.fraud_flags
  WHERE resource_type = 'vehicle'
    AND resource_id = v.id
  ORDER BY created_at DESC
  LIMIT 1
) ff ON true
WHERE v.status = 'suspended'
  AND COALESCE(v.is_deleted, false) = false
  AND o.status = 'approved'
  AND b.status = 'approved'
  AND COALESCE(b.is_deleted, false) = false
  AND (
    ff.reason ILIKE 'AI Moderation Auto-Suspension%'
    OR ff.reason IS NULL
  )
ORDER BY v.created_at DESC;

-- =============================================================================
-- STEP B — APPROVAL-GATED ONE-TIME RECOVERY UPDATE (COMMENTED OUT)
-- Review Step A results first. Uncomment ONLY with explicit owner approval.
-- =============================================================================
-- BEGIN;
--
-- UPDATE public.vehicles v
-- SET
--   status = 'approved',
--   suspended_at = NULL,
--   updated_at = now()
-- WHERE v.status = 'suspended'
--   AND COALESCE(v.is_deleted, false) = false
--   AND EXISTS (
--     SELECT 1
--     FROM public.fraud_flags ff
--     WHERE ff.resource_type = 'vehicle'
--       AND ff.resource_id = v.id
--       AND ff.reason ILIKE 'AI Moderation Auto-Suspension%'
--   )
-- RETURNING v.id, v.title, v.status;
--
-- COMMIT;
