import type { createAdminClient } from "@/lib/supabase/admin";

type AdminSupabaseClient = ReturnType<typeof createAdminClient>;

export interface AdminVendorsPageQueryInput {
  supabase: AdminSupabaseClient;
  statusFilter: string;
  page: number;
  pageSize: number;
  searchQuery?: string;
}

export interface AdminVendorsPageQueryResult {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  vendors: any[];
  filteredTotal: number;
  counts: {
    pending: number;
    approved: number;
    suspended: number;
    rejected: number;
  };
}

/**
 * Sanitizes free-text user input for safe interpolation inside a PostgREST `.or(...)`
 * `ilike` filter. Removes filter-syntax delimiters (commas, parentheses, asterisks,
 * quotes, backslashes) so arbitrary search strings can never break PostgREST parsing.
 */
export function sanitizePostgrestSearchTerm(raw: string): string {
  return raw
    .trim()
    .replace(/[,()*\\'"%]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

/**
 * Builds the PostgREST `.or(...)` clause matching organization name, ABN,
 * billing_email, and any organization IDs whose owner profile matched `full_name`.
 */
export function buildVendorSearchOrFilter(
  sanitizedTerm: string,
  ownerMatchedOrgIds: string[] = [],
): string {
  const pattern = `%${sanitizedTerm}%`;
  const clauses = [
    `name.ilike.${pattern}`,
    `abn.ilike.${pattern}`,
    `billing_email.ilike.${pattern}`,
  ];

  const uniqueIds = Array.from(
    new Set(
      ownerMatchedOrgIds.filter((id) =>
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id),
      ),
    ),
  );

  if (uniqueIds.length > 0) {
    clauses.push(`id.in.(${uniqueIds.join(",")})`);
  }

  return clauses.join(",");
}

async function findOwnerMatchedOrganizationIds(
  supabase: AdminSupabaseClient,
  sanitizedTerm: string,
): Promise<string[]> {
  try {
    const { data: matchingProfiles, error: profileErr } = await supabase
      .from("profiles")
      .select("id")
      .ilike("full_name", `%${sanitizedTerm}%`)
      .limit(100);

    if (profileErr || !Array.isArray(matchingProfiles) || matchingProfiles.length === 0) {
      return [];
    }

    const userIds = matchingProfiles
      .map((p: { id?: string | null }) => p.id)
      .filter((id): id is string => Boolean(id));

    if (userIds.length === 0) return [];

    const { data: memberships, error: memberErr } = await supabase
      .from("organization_members")
      .select("organization_id")
      .in("user_id", userIds)
      .limit(200);

    if (memberErr || !Array.isArray(memberships)) {
      return [];
    }

    return memberships
      .map((m: { organization_id?: string | null }) => m.organization_id)
      .filter((id): id is string => Boolean(id));
  } catch {
    return [];
  }
}

/**
 * Server-side query for /admin/vendors.
 * Applies case-insensitive search across organization name, ABN, billing_email, and
 * owner full_name BEFORE pagination across the selected status tab, while keeping
 * all 4 status tab counts intact.
 */
export async function fetchAdminVendorsPageData({
  supabase,
  statusFilter,
  page,
  pageSize,
  searchQuery = "",
}: AdminVendorsPageQueryInput): Promise<AdminVendorsPageQueryResult> {
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;
  const sanitizedSearch = sanitizePostgrestSearchTerm(searchQuery);

  const ownerMatchedOrgIds = sanitizedSearch
    ? await findOwnerMatchedOrganizationIds(supabase, sanitizedSearch)
    : [];

  let vendorsQuery = supabase
    .from("organizations")
    .select(
      `
      id, name, slug, abn, billing_email, phone, status, created_at, suspended_at,
      branches(count),
      organization_members(user_id, profiles(full_name))
    `,
      { count: "exact" },
    )
    .eq("status", statusFilter);

  if (sanitizedSearch) {
    vendorsQuery = vendorsQuery.or(
      buildVendorSearchOrFilter(sanitizedSearch, ownerMatchedOrgIds),
    );
  }

  const [
    { data: vendors, count: filteredCount, error },
    { count: pendingCount },
    { count: approvedCount },
    { count: suspendedCount },
    { count: rejectedCount },
  ] = await Promise.all([
    vendorsQuery.order("created_at", { ascending: false }).range(from, to),
    supabase.from("organizations").select("id", { count: "exact", head: true }).eq("status", "pending"),
    supabase.from("organizations").select("id", { count: "exact", head: true }).eq("status", "approved"),
    supabase.from("organizations").select("id", { count: "exact", head: true }).eq("status", "suspended"),
    supabase.from("organizations").select("id", { count: "exact", head: true }).eq("status", "rejected"),
  ]);

  if (error) {
    throw new Error(`Failed to fetch vendors: ${error.message}`);
  }

  const counts = {
    pending: pendingCount ?? 0,
    approved: approvedCount ?? 0,
    suspended: suspendedCount ?? 0,
    rejected: rejectedCount ?? 0,
  };

  const tabCountFallback =
    counts[statusFilter as keyof typeof counts] ?? (vendors ?? []).length;

  return {
    vendors: vendors ?? [],
    filteredTotal: sanitizedSearch
      ? (filteredCount ?? (vendors ?? []).length)
      : (filteredCount ?? tabCountFallback),
    counts,
  };
}
