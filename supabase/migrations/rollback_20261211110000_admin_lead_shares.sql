-- Rollback: rollback_20261211110000_admin_lead_shares.sql
-- Purpose: Safely revert 20261211110000_admin_lead_shares.sql if required.
-- NOTE: Only run manually during a planned rollback.

-- Restore leads & messages RLS policies from 20261117110000_lead_vendor_assignments.sql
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
      )
  )
);

drop policy if exists "admins manage lead shares" on public.lead_shares;
drop policy if exists "admins and recipient orgs read lead shares" on public.lead_shares;

drop index if exists public.idx_lead_shares_shared_by;
drop index if exists public.idx_lead_shares_recipient_shared_at;
drop index if exists public.idx_lead_shares_lead_shared_at;
drop index if exists public.idx_lead_shares_unique_active_recipient;
drop table if exists public.lead_shares;

alter table public.lead_vendor_assignments
  drop constraint if exists lead_vendor_assignments_source_check;

alter table public.lead_vendor_assignments
  drop column if exists assignment_source;
