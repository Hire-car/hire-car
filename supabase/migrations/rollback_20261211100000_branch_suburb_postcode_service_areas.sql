-- Rollback: rollback_20261211100000_branch_suburb_postcode_service_areas.sql
-- Purpose: Safely revert 20261211100000_branch_suburb_postcode_service_areas.sql if required.
-- NOTE: Only run manually during a planned rollback. Dropping columns removes newly saved suburb/service-area data.

drop policy if exists "org members manage own branch service areas" on public.branch_service_areas;
drop policy if exists "public reads approved branch service areas" on public.branch_service_areas;

drop index if exists public.idx_branch_service_areas_postcode;
drop index if exists public.idx_branch_service_areas_suburb_state;
drop index if exists public.idx_branch_service_areas_branch;
drop table if exists public.branch_service_areas;

drop index if exists public.idx_branches_service_suburbs_gin;
drop index if exists public.idx_branches_state_upper;
drop index if exists public.idx_branches_postcode;
drop index if exists public.idx_branches_suburb_lower;

alter table public.branches
  drop constraint if exists branches_postcode_au_format_check;

alter table public.branches
  drop column if exists service_suburbs,
  drop column if exists longitude,
  drop column if exists latitude,
  drop column if exists postcode,
  drop column if exists suburb;
