-- =============================================================================
-- Rollback: 20261218150000_optional_abn_and_listing_defaults.down.sql
-- Note: Re-applying NOT NULL on public.organizations.abn is ONLY safe if no
--       rows currently have abn IS NULL or abn = ''.
-- =============================================================================

BEGIN;

ALTER TABLE public.organizations
  DROP CONSTRAINT IF EXISTS organizations_abn_check;

ALTER TABLE public.organizations
  ADD CONSTRAINT organizations_abn_check
  CHECK (abn ~ '^[0-9]{11}$');

-- Uncomment only after backfilling any NULL ABNs:
-- ALTER TABLE public.organizations ALTER COLUMN abn SET NOT NULL;

COMMIT;
