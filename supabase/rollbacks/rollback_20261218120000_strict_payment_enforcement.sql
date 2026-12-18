-- ============================================================================
-- Rollback: rollback_20261218120000_strict_payment_enforcement.sql
-- Purpose:  Safe rollback for 20261218120000_strict_payment_enforcement.sql
--           Restores vehicles.is_public = true before dropping column/index/helper.
-- ============================================================================

BEGIN;

DROP FUNCTION IF EXISTS public.is_org_subscription_active(uuid);

DROP INDEX IF EXISTS public.idx_vehicles_public_visibility;

ALTER TABLE public.vehicles
  DROP COLUMN IF EXISTS is_public;

-- Restore previous Starter vehicle_limit value if rolling back completely
UPDATE public.plans
SET vehicle_limit = 10
WHERE code = 'starter';

COMMIT;
