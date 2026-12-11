-- Migration: 20261211110000_admin_lead_shares.sql
-- Purpose: Support admin-initiated lead sharing to additional vendors with full audit history and RLS isolation.
-- Safety: Strictly additive, idempotent, preserves original leads, lead_vendor_assignments, and customer records.

-- 1. Add assignment_source column to lead_vendor_assignments to distinguish primary, location-matched, and admin-shared leads
alter table public.lead_vendor_assignments
  add column if not exists assignment_source text not null default 'location_match';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'lead_vendor_assignments_source_check'
      and conrelid = 'public.lead_vendor_assignments'::regclass
  ) then
    alter table public.lead_vendor_assignments
      add constraint lead_vendor_assignments_source_check
      check (assignment_source in ('primary', 'location_match', 'admin_share'));
  end if;
end $$;

-- 2. Dedicated audit & history table for admin lead sharing
create table if not exists public.lead_shares (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads(id) on delete cascade,
  source_organization_id uuid references public.organizations(id) on delete set null,
  recipient_organization_id uuid not null references public.organizations(id) on delete cascade,
  shared_by_user_id uuid not null references public.profiles(id) on delete restrict,
  shared_at timestamptz not null default now(),
  status text not null default 'shared' check (status in ('shared', 'viewed', 'contacted', 'converted', 'closed', 'revoked')),
  notes text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Prevent accidental duplicate active sharing records for the same lead + recipient vendor
create unique index if not exists idx_lead_shares_unique_active_recipient
  on public.lead_shares (lead_id, recipient_organization_id)
  where status <> 'revoked';

-- Indexes for admin history lookups and vendor dashboard queries
create index if not exists idx_lead_shares_lead_shared_at
  on public.lead_shares (lead_id, shared_at desc);

create index if not exists idx_lead_shares_recipient_shared_at
  on public.lead_shares (recipient_organization_id, shared_at desc)
  where status <> 'revoked';

create index if not exists idx_lead_shares_shared_by
  on public.lead_shares (shared_by_user_id, shared_at desc);

-- 3. Enable RLS on lead_shares
alter table public.lead_shares enable row level security;

-- Admins can view all lead sharing history; recipient vendors can ONLY see active share records addressed to their own org
drop policy if exists "admins and recipient orgs read lead shares" on public.lead_shares;
create policy "admins and recipient orgs read lead shares"
  on public.lead_shares
  for select
  to authenticated
  using (
    app_private.is_platform_admin()
    or (
      status <> 'revoked'
      and app_private.is_org_member(recipient_organization_id)
    )
  );

-- Only platform admins can create, update, or delete share records directly
drop policy if exists "admins manage lead shares" on public.lead_shares;
create policy "admins manage lead shares"
  on public.lead_shares
  for all
  to authenticated
  using (app_private.is_platform_admin())
  with check (app_private.is_platform_admin());

-- 4. Defense-in-depth: extend public.leads & public.messages SELECT/INSERT RLS to include active lead_shares
drop policy if exists "members read own leads" on public.leads;
create policy "members read own leads" on public.leads
  for select using (
    customer_user_id = auth.uid()
    or lower(customer_email) = (select lower(email) from public.profiles where id = auth.uid())
    or app_private.is_org_member(vendor_id)
    or app_private.is_platform_admin()
    or exists (
      select 1 from public.lead_vendor_assignments lva
      where lva.lead_id = leads.id
        and app_private.is_org_member(lva.organization_id)
    )
    or exists (
      select 1 from public.lead_shares ls
      where ls.lead_id = leads.id
        and ls.status <> 'revoked'
        and app_private.is_org_member(ls.recipient_organization_id)
    )
  );

drop policy if exists "users can read messages for their leads" on public.messages;
create policy "users can read messages for their leads"
on public.messages
for select
to public
using (
  exists (
    select 1 from public.leads l
    where l.id = messages.lead_id
      and (
        l.customer_user_id = auth.uid()
        or lower(l.customer_email) = (select lower(profiles.email) from public.profiles where profiles.id = auth.uid())
        or app_private.is_org_member(l.vendor_id)
        or exists (
          select 1 from public.lead_vendor_assignments lva
          where lva.lead_id = l.id
            and app_private.is_org_member(lva.organization_id)
        )
        or exists (
          select 1 from public.lead_shares ls
          where ls.lead_id = l.id
            and ls.status <> 'revoked'
            and app_private.is_org_member(ls.recipient_organization_id)
        )
        or app_private.is_platform_admin()
      )
  )
);

drop policy if exists "users can insert messages for their leads" on public.messages;
create policy "users can insert messages for their leads"
on public.messages
for insert
to public
with check (
  sender_user_id = auth.uid()
  and exists (
    select 1 from public.leads l
    where l.id = messages.lead_id
      and (
        l.customer_user_id = auth.uid()
        or lower(l.customer_email) = (select lower(profiles.email) from public.profiles where profiles.id = auth.uid())
        or app_private.is_org_member(l.vendor_id)
        or exists (
          select 1 from public.lead_vendor_assignments lva
          where lva.lead_id = l.id
            and app_private.is_org_member(lva.organization_id)
        )
        or exists (
          select 1 from public.lead_shares ls
          where ls.lead_id = l.id
            and ls.status <> 'revoked'
            and app_private.is_org_member(ls.recipient_organization_id)
        )
      )
  )
);

comment on table public.lead_shares is
  'Audit trail and permission records for leads shared by platform administrators with additional eligible vendors.';
