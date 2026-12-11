-- =============================================================================
-- Rollback: rollback_20261211130000_admin_vendor_branch_onboarding_rpc.sql
-- Purpose: Reverses 20261211130000_admin_vendor_branch_onboarding_rpc.sql safely.
-- =============================================================================

DROP FUNCTION IF EXISTS public.admin_create_vendor_and_branch(
  UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, public.approval_status, TEXT, public.approval_status
);

ALTER TABLE public.admin_action_logs
  DROP CONSTRAINT IF EXISTS admin_action_logs_target_type_check;
ALTER TABLE public.admin_action_logs
  ADD CONSTRAINT admin_action_logs_target_type_check
  CHECK (target_type IN ('branch', 'vehicle'));

ALTER TABLE public.admin_action_logs
  DROP CONSTRAINT IF EXISTS admin_action_logs_action_check;
ALTER TABLE public.admin_action_logs
  ADD CONSTRAINT admin_action_logs_action_check
  CHECK (action IN ('status_change', 'delete', 'plan_assign'));

ALTER TABLE public.branch_subscriptions
  DROP CONSTRAINT IF EXISTS branch_subscriptions_payment_source_check;
ALTER TABLE public.branch_subscriptions
  DROP COLUMN IF EXISTS payment_source;
