-- =============================================================================
-- Rollback: rollback_20261211150000_owner_only_subscriptions_rls.sql
-- =============================================================================

DROP POLICY IF EXISTS "owners manage branch subscriptions" ON public.branch_subscriptions;
CREATE POLICY "admins manage branch subscriptions"
  ON public.branch_subscriptions
  FOR ALL
  USING (app_private.is_platform_admin())
  WITH CHECK (app_private.is_platform_admin());

DROP FUNCTION IF EXISTS app_private.is_owner_or_super_admin();
