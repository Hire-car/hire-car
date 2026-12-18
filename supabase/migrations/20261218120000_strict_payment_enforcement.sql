-- ============================================================================
-- Migration: 20261218120000_strict_payment_enforcement.sql
-- Purpose:   Strict Payment Enforcement & Subscription Integrity
--
-- Policies enforced:
--   1. Auto-unpublish on expiry / cancellation (zero grace period, zero deletion)
--      via public.vehicles.is_public + real-time subscription visibility checks.
--   2. Stripe Single Source of Truth via public.is_org_subscription_active(uuid):
--      branch_subscriptions NEVER overrides a canceled, past_due, or expired
--      Stripe subscription.
--   3. Status accuracy: fixes app_private.atomic_subscription_revert_to_starter
--      so canceled/deleted subscriptions are marked status = 'canceled' (NEVER
--      'active'), cancels Stripe-backed branch_subscriptions, and sets
--      vehicles.is_public = false (preserving all vehicles & photos).
--   4. Starter plan vehicle limit aligned from 10 -> 5 to match /pricing.
--
-- Idempotent and non-destructive: safe to re-run; NEVER deletes any rows.
-- ============================================================================

BEGIN;

-- 1. Align Starter plan vehicle limit from 10 -> 5 (matches pricing catalog)
UPDATE public.plans
SET vehicle_limit = 5
WHERE code = 'starter'
  AND (vehicle_limit IS NULL OR vehicle_limit <> 5);

-- 2. Add non-destructive public visibility flag to public.vehicles
ALTER TABLE public.vehicles
  ADD COLUMN IF NOT EXISTS is_public boolean NOT NULL DEFAULT true;

COMMENT ON COLUMN public.vehicles.is_public IS
  'Controls whether an approved vehicle is publicly visible on search/locations/vendor pages. Automatically toggled false on subscription expiry/cancellation and true on renewal without deleting data.';

-- Partial index for fast public listing & visibility sync queries
CREATE INDEX IF NOT EXISTS idx_vehicles_public_visibility
  ON public.vehicles (organization_id, is_public, status)
  WHERE is_deleted = false;

-- 3. Authoritative DB helper: checks if an organization has an active, unexpired subscription.
--    Stripe is the single source of truth; branch_subscriptions NEVER overrides a canceled,
--    past_due, unpaid, incomplete, or expired Stripe subscription.
CREATE OR REPLACE FUNCTION public.is_org_subscription_active(p_org_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sub RECORD;
  v_has_manual_branch boolean := false;
BEGIN
  IF p_org_id IS NULL THEN
    RETURN false;
  END IF;

  SELECT
    status,
    payment_source,
    stripe_subscription_id,
    current_period_end
  INTO v_sub
  FROM public.subscriptions
  WHERE organization_id = p_org_id
  LIMIT 1;

  IF FOUND THEN
    -- Manual offline org subscription (admin-assigned without Stripe)
    IF v_sub.payment_source = 'manual_offline' AND v_sub.stripe_subscription_id IS NULL THEN
      IF v_sub.status = 'active'
         AND (v_sub.current_period_end IS NULL OR v_sub.current_period_end > now()) THEN
        RETURN true;
      END IF;
      RETURN false;
    END IF;

    -- Stripe-governed subscription: strict active + Stripe ID + unexpired period_end (zero grace)
    IF v_sub.status = 'active'
       AND v_sub.stripe_subscription_id IS NOT NULL
       AND v_sub.current_period_end IS NOT NULL
       AND v_sub.current_period_end > now() THEN
      RETURN true;
    END IF;

    -- Any canceled, past_due, unpaid, incomplete, unlinked, or expired org subscription
    -- MUST fail closed and NEVER fall back to stale branch_subscriptions rows.
    RETURN false;
  END IF;

  -- No row in public.subscriptions: allow only explicit active manual_offline branch subscription
  SELECT EXISTS (
    SELECT 1
    FROM public.branch_subscriptions bs
    WHERE bs.organization_id = p_org_id
      AND bs.status = 'active'
      AND COALESCE(bs.payment_source, 'manual_offline') = 'manual_offline'
  ) INTO v_has_manual_branch;

  RETURN v_has_manual_branch;
END;
$$;

REVOKE ALL ON FUNCTION public.is_org_subscription_active(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_org_subscription_active(uuid) TO anon, authenticated, service_role;

-- 4. Fix legacy atomic_subscription_revert_to_starter RPC:
--    Previously this set plan_code = 'starter', status = 'active' on Stripe deletion,
--    causing canceled vendors to remain permanently active.
--    Now it marks status = 'canceled', cancels Stripe-backed branch_subscriptions,
--    and sets vehicles.is_public = false (preserving all vehicles and photos).
CREATE OR REPLACE FUNCTION app_private.atomic_subscription_revert_to_starter(
  p_organization_id uuid,
  p_stripe_subscription_id text,
  p_expected_version integer DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_current_id uuid;
  v_current_sub_id text;
  v_current_version integer;
BEGIN
  -- Acquire row-level exclusive lock on the organization's subscription
  SELECT id, stripe_subscription_id, version
  INTO v_current_id, v_current_sub_id, v_current_version
  FROM public.subscriptions
  WHERE organization_id = p_organization_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  -- 1. Verify identity: if stripe_subscription_id does not match, subscription was superseded
  IF v_current_sub_id IS DISTINCT FROM p_stripe_subscription_id THEN
    RETURN false;
  END IF;

  -- 2. Verify optimistic version if provided
  IF p_expected_version IS NOT NULL AND v_current_version != p_expected_version THEN
    RETURN false;
  END IF;

  -- 3. Atomically mark subscription as CANCELED (NEVER 'active')
  UPDATE public.subscriptions
  SET
    status = 'canceled',
    stripe_subscription_id = NULL,
    cancel_at_period_end = false,
    canceled_at = now(),
    updated_at = now()
  WHERE id = v_current_id;

  -- 4. Cancel any Stripe-backed branch_subscriptions for this organization so stale rows cannot leak access
  UPDATE public.branch_subscriptions
  SET
    status = 'canceled',
    updated_at = now()
  WHERE organization_id = p_organization_id
    AND payment_source = 'stripe'
    AND status = 'active';

  -- 5. Immediately unpublish all vehicles for this organization (NEVER delete vehicles or photos)
  UPDATE public.vehicles
  SET
    is_public = false,
    updated_at = now()
  WHERE organization_id = p_organization_id
    AND is_public = true;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION app_private.atomic_subscription_revert_to_starter(uuid, text, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.atomic_subscription_revert_to_starter(uuid, text, integer) FROM anon;
REVOKE ALL ON FUNCTION app_private.atomic_subscription_revert_to_starter(uuid, text, integer) FROM authenticated;
GRANT EXECUTE ON FUNCTION app_private.atomic_subscription_revert_to_starter(uuid, text, integer) TO service_role;

COMMIT;
