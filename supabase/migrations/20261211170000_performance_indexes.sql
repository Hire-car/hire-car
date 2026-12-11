-- Idempotent composite indexes to eliminate sequential scans and external sort
-- operations on high-traffic admin and public listing queries.

BEGIN;

-- 1. Organizations: /admin/vendors tabs & dashboard pending queues filter by status + order by created_at DESC
CREATE INDEX IF NOT EXISTS idx_organizations_status_created_at
  ON public.organizations (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_organizations_created_at_desc
  ON public.organizations (created_at DESC);

-- 2. Branches: /admin/branches filter tabs + sorted directory views
CREATE INDEX IF NOT EXISTS idx_branches_status_created_at
  ON public.branches (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_branches_created_at_desc
  ON public.branches (created_at DESC);

-- 3. Vehicles: /admin/listings status tabs + created_at DESC pagination
CREATE INDEX IF NOT EXISTS idx_vehicles_status_created_at
  ON public.vehicles (status, created_at DESC);

-- 4. Leads: /admin/leads recent leads list & status filters
CREATE INDEX IF NOT EXISTS idx_leads_created_at_desc
  ON public.leads (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_leads_status_created_at
  ON public.leads (status, created_at DESC);

-- 5. Subscriptions & branch_subscriptions: billing & effective plan lookups
CREATE INDEX IF NOT EXISTS idx_subscriptions_created_at_desc
  ON public.subscriptions (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_subscriptions_org_status
  ON public.subscriptions (organization_id, status);

CREATE INDEX IF NOT EXISTS idx_branch_subscriptions_status_branch
  ON public.branch_subscriptions (status, branch_id);

COMMIT;
