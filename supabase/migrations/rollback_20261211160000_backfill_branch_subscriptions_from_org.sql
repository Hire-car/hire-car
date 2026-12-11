-- =============================================================================
-- Rollback: rollback_20261211160000_backfill_branch_subscriptions_from_org.sql
-- Purpose: Safely reverse RPC & backfill additions from 20261211160000 without
--          destroying branch_subscriptions rows assigned explicitly by admins.
-- =============================================================================

DROP FUNCTION IF EXISTS public.admin_assign_branch_plan(UUID, UUID, TEXT);

-- Remove only backfill rows inserted with assigned_by_admin_id IS NULL
DELETE FROM public.branch_subscriptions
WHERE assigned_by_admin_id IS NULL
  AND payment_source = 'manual_offline';

ALTER TABLE public.subscriptions
  DROP CONSTRAINT IF EXISTS subscriptions_payment_source_check;

ALTER TABLE public.subscriptions
  DROP COLUMN IF EXISTS payment_source;
