-- =============================================================================
-- Local Development & Manual QA Seed Data (Idempotent — ON CONFLICT DO NOTHING)
-- Preserves all existing local organizations, branches, vehicles, leads & logs.
--
-- Scenarios seeded for Superadmin Panel manual QA:
--   1. Brisbane Coastal Rentals (brisbane.pending@hirecar.test):
--      - Pending branch with NO subscription plan assigned
--      - Pending vehicle (2024 Toyota Corolla Hybrid)
--   2. Adelaide Executive Fleet (adelaide.growth@hirecar.test):
--      - Approved branch assigned to the "Growth" plan (via branch_subscriptions)
--      - Approved vehicle with both Daily ($89) & Weekly ($540) rates
--      - Soft-deleted branch (status='deleted', is_deleted=true) with an attached
--        vehicle to prove deleted branches are completely hidden from public search & SEO
--   3. Sydney Prestige Cars (existing org):
--      - Suspended vehicle (2023 Audi A4 Suspended QA) to prove suspended vehicles
--        are completely hidden from public search & SEO while counted in Admin
-- =============================================================================

-- 1. Seed QA Vendor Organizations
INSERT INTO public.organizations (
  id, name, slug, abn, billing_email, phone, address, status, verified_at
)
VALUES
  (
    '40000000-0000-4000-8000-000000000004',
    'Brisbane Coastal Rentals',
    'brisbane-coastal-rentals',
    '44556677884',
    'brisbane.pending@hirecar.test',
    '+61730000004',
    '45 Eagle Street, Brisbane QLD 4000',
    'approved',
    now()
  ),
  (
    '50000000-0000-4000-8000-000000000005',
    'Adelaide Executive Fleet',
    'adelaide-executive-fleet',
    '55667788995',
    'adelaide.growth@hirecar.test',
    '+61880000005',
    '120 King William Street, Adelaide SA 5000',
    'approved',
    now()
  )
ON CONFLICT (id) DO NOTHING;

-- 2. Seed QA Branches
--    a) Pending branch with NO plan assigned
--    b) Approved branch assigned to Growth plan
--    c) Soft-deleted branch (status='deleted', is_deleted=true)
INSERT INTO public.branches (
  id, organization_id, name, slug, city, state, address, phone, status, is_deleted, deleted_at
)
VALUES
  (
    'b0000000-0000-4000-8000-000000000006',
    '40000000-0000-4000-8000-000000000004',
    'Brisbane Airport Pending Branch',
    'brisbane-airport-pending',
    'Brisbane',
    'QLD',
    '11 The Circuit, Brisbane Airport QLD 4008',
    '+61730000006',
    'pending',
    false,
    NULL
  ),
  (
    'b0000000-0000-4000-8000-000000000007',
    '50000000-0000-4000-8000-000000000005',
    'Adelaide CBD Growth Branch',
    'adelaide-cbd-growth',
    'Adelaide',
    'SA',
    '120 King William Street, Adelaide SA 5000',
    '+61880000007',
    'approved',
    false,
    NULL
  ),
  (
    'b0000000-0000-4000-8000-000000000008',
    '50000000-0000-4000-8000-000000000005',
    'Glenelg Closed Branch (Deleted QA)',
    'glenelg-closed-deleted-qa',
    'Adelaide',
    'SA',
    '22 Jetty Road, Glenelg SA 5045',
    '+61880000008',
    'deleted',
    true,
    now()
  )
ON CONFLICT (id) DO NOTHING;

-- 3. Assign "Growth" plan to the Approved Adelaide branch ONLY (Brisbane Pending branch intentionally has NO plan)
INSERT INTO public.branch_subscriptions (
  id, branch_id, organization_id, plan_code, status
)
VALUES
  (
    'd0000000-0000-4000-8000-000000000007',
    'b0000000-0000-4000-8000-000000000007',
    '50000000-0000-4000-8000-000000000005',
    'growth',
    'active'
  )
ON CONFLICT (branch_id) DO NOTHING;

-- 4. Seed QA Vehicles:
--    a) Pending vehicle on Brisbane Pending Branch
--    b) Approved vehicle with Daily + Weekly rates on Adelaide Growth Branch
--    c) Suspended vehicle on Sydney CBD Branch (must be hidden publicly)
--    d) Vehicle attached to Soft-Deleted Glenelg branch (must be hidden publicly)
INSERT INTO public.vehicles (
  id, organization_id, branch_id, slug, title, make, model, year, seats, fuel,
  transmission, category, price_per_day_aud, weekly_rate_aud, status, suspended_at, is_deleted
)
VALUES
  (
    'c0000000-0000-4000-8000-000000000007',
    '40000000-0000-4000-8000-000000000004',
    'b0000000-0000-4000-8000-000000000006',
    'qa-pending-toyota-corolla-2024',
    '2024 Toyota Corolla Hybrid (Pending QA)',
    'Toyota',
    'Corolla Hybrid',
    2024,
    5,
    'Hybrid',
    'Automatic',
    'Sedan',
    65,
    390,
    'pending',
    NULL,
    false
  ),
  (
    'c0000000-0000-4000-8000-000000000008',
    '50000000-0000-4000-8000-000000000005',
    'b0000000-0000-4000-8000-000000000007',
    'adelaide-hyundai-tucson-2024',
    '2024 Hyundai Tucson Elite',
    'Hyundai',
    'Tucson Elite',
    2024,
    5,
    'Hybrid',
    'Automatic',
    'SUV',
    89,
    540,
    'approved',
    NULL,
    false
  ),
  (
    'c0000000-0000-4000-8000-000000000009',
    '10000000-0000-4000-8000-000000000001',
    'b0000000-0000-4000-8000-000000000001',
    'qa-suspended-audi-a4-2023',
    '2023 Audi A4 Sedan (Suspended QA)',
    'Audi',
    'A4',
    2023,
    5,
    'Petrol',
    'Automatic',
    'Sedan',
    135,
    820,
    'suspended',
    now(),
    false
  ),
  (
    'c0000000-0000-4000-8000-000000000010',
    '50000000-0000-4000-8000-000000000005',
    'b0000000-0000-4000-8000-000000000008',
    'qa-deleted-branch-camry-2023',
    '2023 Toyota Camry (Deleted Branch QA)',
    'Toyota',
    'Camry',
    2023,
    5,
    'Hybrid',
    'Automatic',
    'Sedan',
    75,
    450,
    'approved',
    NULL,
    false
  )
ON CONFLICT (id) DO NOTHING;
