-- Migration: 20261211100000_branch_suburb_postcode_service_areas.sql
-- Purpose: Add branch suburb, Australian postcode, coordinates, and multi-suburb service area support.
-- Safety: Strictly additive, idempotent, preserves all existing branch rows and foreign keys.

-- 1. Extend public.branches with suburb, postcode, coordinates, and denormalized service_suburbs array
alter table public.branches
  add column if not exists suburb text,
  add column if not exists postcode text,
  add column if not exists latitude double precision,
  add column if not exists longitude double precision,
  add column if not exists service_suburbs text[] not null default '{}'::text[];

-- Add safe Australian 4-digit postcode check constraint if not already present
do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'branches_postcode_au_format_check'
      and conrelid = 'public.branches'::regclass
  ) then
    alter table public.branches
      add constraint branches_postcode_au_format_check
      check (postcode is null or postcode ~ '^[0-9]{4}$');
  end if;
end $$;

-- 2. Normalized relational table for branch service-area suburbs
create table if not exists public.branch_service_areas (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id) on delete cascade,
  suburb text not null,
  suburb_normalized text generated always as (lower(trim(suburb))) stored,
  state text not null,
  postcode text check (postcode is null or postcode ~ '^[0-9]{4}$'),
  created_at timestamptz not null default now(),
  constraint branch_service_areas_unique_branch_suburb unique (branch_id, suburb_normalized, state)
);

-- 3. Indexes for fast location & service-area search without full-table scans
create index if not exists idx_branches_suburb_lower
  on public.branches (lower(suburb))
  where suburb is not null;

create index if not exists idx_branches_postcode
  on public.branches (postcode)
  where postcode is not null;

create index if not exists idx_branches_state_upper
  on public.branches (upper(state));

create index if not exists idx_branches_service_suburbs_gin
  on public.branches using gin (service_suburbs);

create index if not exists idx_branch_service_areas_branch
  on public.branch_service_areas (branch_id);

create index if not exists idx_branch_service_areas_suburb_state
  on public.branch_service_areas (suburb_normalized, upper(state));

create index if not exists idx_branch_service_areas_postcode
  on public.branch_service_areas (postcode)
  where postcode is not null;

-- 4. Enable Row Level Security on branch_service_areas
alter table public.branch_service_areas enable row level security;

drop policy if exists "public reads approved branch service areas" on public.branch_service_areas;
create policy "public reads approved branch service areas"
  on public.branch_service_areas
  for select
  using (
    exists (
      select 1
      from public.branches b
      where b.id = branch_service_areas.branch_id
        and b.status = 'approved'
    )
  );

drop policy if exists "org members manage own branch service areas" on public.branch_service_areas;
create policy "org members manage own branch service areas"
  on public.branch_service_areas
  for all
  to authenticated
  using (
    app_private.is_platform_admin()
    or exists (
      select 1
      from public.branches b
      where b.id = branch_service_areas.branch_id
        and app_private.is_org_member(b.organization_id)
    )
  )
  with check (
    app_private.is_platform_admin()
    or exists (
      select 1
      from public.branches b
      where b.id = branch_service_areas.branch_id
        and app_private.is_org_member(b.organization_id)
    )
  );

comment on table public.branch_service_areas is
  'Authoritative list of suburbs served by each vendor branch for vehicle search and location visibility.';
comment on column public.branches.service_suburbs is
  'Denormalized display list of service-area suburbs synchronized with public.branch_service_areas.';
