import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  ensureUserCanManageOrganization,
  getVehicleLimitInfo,
  type VehicleLimitInfo,
} from "@/lib/data/vendor";
import { userIsOwnerOrSuperAdmin } from "@/lib/security/auth";
import { organizationHasFeature } from "@/lib/plan-features";
import { resolveVehicleImage, type VehicleImageRecord } from "@/lib/image-utils";
import {
  ACTIVE_VEHICLE_APPROVAL_STATUSES,
  applyActiveVehicleFilter,
} from "@/lib/vehicles/active-statuses";

const uuidSchema = z.string().uuid();

type AuthUserLike = {
  id: string;
  email?: string;
  app_metadata?: Record<string, unknown>;
};

export interface VehicleAuthorizationResult {
  actorRole: "vendor" | "super_admin";
  organizationId: string;
}

/**
 * Authorizes a user to create, view, edit, or manage vehicle listings for an organization.
 * Allows either active organization members (`owner | admin | manager`) OR authorized
 * platform Super Admins / Owners (`OWNER_ONLY_ROLES`) for existing organizations.
 */
export async function authorizeVehicleOrganizationAccess(
  user: AuthUserLike,
  organizationId: string,
): Promise<VehicleAuthorizationResult> {
  if (!uuidSchema.safeParse(organizationId).success) {
    throw new Error("Invalid organization ID.");
  }

  try {
    await ensureUserCanManageOrganization(user.id, organizationId);
    return { actorRole: "vendor", organizationId };
  } catch {
    const isSuperAdmin = await userIsOwnerOrSuperAdmin(user);
    if (!isSuperAdmin) {
      throw new Error("You do not have permission to manage this organization.");
    }

    const supabase = createAdminClient();
    const { data: org, error } = await supabase
      .from("organizations")
      .select("id")
      .eq("id", organizationId)
      .maybeSingle();

    if (error || !org) {
      throw new Error("Target vendor organization not found.");
    }

    return { actorRole: "super_admin", organizationId };
  }
}

export interface AdminFleetBranch {
  id: string;
  name: string;
  city: string;
  state: string;
  suburb: string | null;
  address: string;
  status: string;
  phone: string | null;
}

export interface AdminFleetResolvedImage {
  id: string;
  storage_path: string;
  alt_text: string;
  sort_order: number;
  approved: boolean;
  url: string | null;
}

export interface AdminFleetVehicle {
  id: string;
  slug: string;
  organization_id: string;
  branch_id: string;
  title: string;
  make: string;
  model: string;
  year: number;
  seats: number;
  fuel: string;
  transmission: string;
  category: string;
  price_per_day_aud: number;
  offer_price_aud: number | null;
  offer_label: string | null;
  daily_distance_limit_km: number | null;
  extra_distance_fee_aud: number | null;
  instant_book: boolean;
  vin: string | null;
  license_plate: string | null;
  color: string | null;
  hourly_rate_aud: number | null;
  weekly_rate_aud: number | null;
  monthly_rate_aud: number | null;
  weekend_rate_aud: number | null;
  notes: string | null;
  free_delivery: boolean;
  free_cancellation: boolean;
  no_hidden_fees: boolean;
  status: string;
  created_at: string;
  updated_at: string;
  suspended_at: string | null;
  branches: {
    id?: string;
    name: string;
    city: string;
    state?: string | null;
    suburb?: string | null;
    status?: string | null;
  } | null;
  vehicle_images: AdminFleetResolvedImage[];
  features: string[];
  thumbnailUrl: string;
}

export interface AdminVendorFleetData {
  entryMode: "vendor" | "branch";
  vendor: {
    id: string;
    name: string;
    slug: string;
    status: string;
    abn: string;
    created_at: string;
  };
  lockedBranch: AdminFleetBranch | null;
  selectedBranchId: string | null;
  branches: AdminFleetBranch[];
  limitInfo: VehicleLimitInfo;
  canUseAi: boolean;
  counts: {
    total: number;
    approved: number;
    pending: number;
    suspended: number;
    rejected: number;
  };
  vehicles: AdminFleetVehicle[];
  totalCount: number;
  page: number;
  pageSize: number;
  editVehicle: AdminFleetVehicle | null;
}

async function resolveAdminVehicleImages(
  supabase: ReturnType<typeof createAdminClient>,
  images: Array<{
    id?: string;
    storage_path: string;
    alt_text?: string | null;
    sort_order?: number | null;
    approved?: boolean | null;
  }>,
): Promise<AdminFleetResolvedImage[]> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const sorted = [...images].sort(
    (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0),
  );

  return Promise.all(
    sorted.map(async (img) => {
      const approved = Boolean(img.approved);
      let url: string | null = null;

      if (approved && supabaseUrl && img.storage_path) {
        const cleanBase = supabaseUrl.replace(/\/+$/, "");
        const cleanPath = img.storage_path.replace(/^\/+/, "");
        url = `${cleanBase}/storage/v1/object/public/vehicle-images/${cleanPath}`;
      }

      if (!url && img.storage_path) {
        const primaryBucket = approved ? "vehicle-images" : "pending-vehicle-images";
        const { data } = await supabase.storage
          .from(primaryBucket)
          .createSignedUrl(img.storage_path, 3600);
        url = data?.signedUrl || null;

        if (!url) {
          const altBucket = approved ? "pending-vehicle-images" : "vehicle-images";
          const retry = await supabase.storage
            .from(altBucket)
            .createSignedUrl(img.storage_path, 3600);
          url = retry.data?.signedUrl || null;
        }
      }

      return {
        id: img.id ?? img.storage_path ?? "",
        storage_path: img.storage_path ?? "",
        alt_text: img.alt_text ?? "",
        sort_order: img.sort_order ?? 0,
        approved,
        url,
      };
    }),
  );
}

const ALL_ADMIN_VISIBLE_VEHICLE_STATUSES = [
  ...ACTIVE_VEHICLE_APPROVAL_STATUSES,
  "draft",
] as const;

function isMissingEnumValueError(
  error: { code?: string | null; message?: string | null } | null | undefined,
): boolean {
  if (!error) return false;
  return (
    error.code === "22P02" ||
    Boolean(error.message?.includes("invalid input value for enum"))
  );
}

function isMissingSchemaError(
  error: { code?: string | null; message?: string | null } | null | undefined,
): boolean {
  if (!error) return false;
  return (
    error.code === "42703" ||
    error.code === "PGRST204" ||
    error.code === "PGRST200" ||
    isMissingEnumValueError(error) ||
    Boolean(
      error.message?.includes("suburb") ||
        error.message?.includes("is_deleted") ||
        error.message?.includes("vehicle_images") ||
        error.message?.includes("vehicle_features"),
    )
  );
}

/**
 * Shared server data loader powering both `/admin/vendors/[vendorId]/listings`
 * and `/admin/branches/[branchId]/vehicles`. Enforces vendor-branch ownership and
 * deliberately omits vendor email / account credentials.
 */
export async function getAdminVendorFleetData(input: {
  vendorId?: string;
  branchId?: string;
  filterBranchId?: string | null;
  page?: number;
  pageSize?: number;
  editVehicleId?: string | null;
}): Promise<AdminVendorFleetData | null> {
  const supabase = createAdminClient();
  const entryMode: "vendor" | "branch" = input.branchId ? "branch" : "vendor";
  let resolvedVendorId = input.vendorId ?? null;
  let lockedBranch: AdminFleetBranch | null = null;

  if (input.branchId) {
    if (!uuidSchema.safeParse(input.branchId).success) {
      return null;
    }

    let branchQuery = await supabase
      .from("branches")
      .select("id, organization_id, name, city, state, suburb, address, status, phone")
      .eq("id", input.branchId)
      .in("status", ACTIVE_VEHICLE_APPROVAL_STATUSES)
      .or("is_deleted.is.null,is_deleted.eq.false")
      .maybeSingle();

    if (branchQuery.error && isMissingSchemaError(branchQuery.error)) {
      branchQuery = await supabase
        .from("branches")
        .select("id, organization_id, name, city, state, address, status, phone")
        .eq("id", input.branchId)
        .in("status", ACTIVE_VEHICLE_APPROVAL_STATUSES)
        .maybeSingle() as unknown as typeof branchQuery;
    }

    if (branchQuery.error || !branchQuery.data) {
      return null;
    }

    const b = branchQuery.data as Record<string, unknown>;
    if (b.status === "deleted" || b.status === "archived" || b.is_deleted === true) {
      return null;
    }
    resolvedVendorId = String(b.organization_id);
    lockedBranch = {
      id: String(b.id),
      name: String(b.name ?? ""),
      city: String(b.city ?? ""),
      state: String(b.state ?? ""),
      suburb: b.suburb ? String(b.suburb) : null,
      address: String(b.address ?? ""),
      status: String(b.status ?? "pending"),
      phone: b.phone ? String(b.phone) : null,
    };
  }

  if (!resolvedVendorId || !uuidSchema.safeParse(resolvedVendorId).success) {
    return null;
  }

  const { data: org, error: orgError } = await supabase
    .from("organizations")
    .select("id, name, slug, status, abn, created_at")
    .eq("id", resolvedVendorId)
    .maybeSingle();

  if (orgError || !org) {
    return null;
  }

  // Fetch vendor's branches (strictly belonging to resolvedVendorId, excluding soft-deleted)
  let branchesRes = await supabase
    .from("branches")
    .select("id, name, city, state, suburb, address, status, phone")
    .eq("organization_id", resolvedVendorId)
    .in("status", ACTIVE_VEHICLE_APPROVAL_STATUSES)
    .or("is_deleted.is.null,is_deleted.eq.false")
    .order("name", { ascending: true });

  if (branchesRes.error && isMissingSchemaError(branchesRes.error)) {
    branchesRes = await supabase
      .from("branches")
      .select("id, name, city, state, address, status, phone")
      .eq("organization_id", resolvedVendorId)
      .in("status", ACTIVE_VEHICLE_APPROVAL_STATUSES)
      .order("name", { ascending: true }) as unknown as typeof branchesRes;
  }

  const branches: AdminFleetBranch[] = (branchesRes.data ?? []).map((b) => {
    const row = b as Record<string, unknown>;
    return {
      id: String(row.id),
      name: String(row.name ?? ""),
      city: String(row.city ?? ""),
      state: String(row.state ?? ""),
      suburb: row.suburb ? String(row.suburb) : null,
      address: String(row.address ?? ""),
      status: String(row.status ?? "pending"),
      phone: row.phone ? String(row.phone) : null,
    };
  });

  // Determine validated active branch filter (never accept another vendor's branch ID)
  let selectedBranchId: string | null = lockedBranch ? lockedBranch.id : null;
  if (!lockedBranch && input.filterBranchId) {
    const validBranch = branches.find((b) => b.id === input.filterBranchId);
    if (validBranch) {
      selectedBranchId = validBranch.id;
    }
  }

  const page = Math.max(1, input.page ?? 1);
  const pageSize = Math.max(1, Math.min(50, input.pageSize ?? 50));
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  const buildVehicleListQuery = (opts: {
    withExtendedCols: boolean;
    includeDraftStatus: boolean;
    bareSelect?: boolean;
  }) => {
    const selectCols = opts.bareSelect
      ? "*"
      : opts.withExtendedCols
        ? "*, branches(id, name, city, state, suburb, status), vehicle_images(id, storage_path, alt_text, approved, sort_order), vehicle_features(feature)"
        : "*, branches(id, name, city, state, status), vehicle_images(id, storage_path, alt_text, approved, sort_order), vehicle_features(feature)";

    let q = supabase
      .from("vehicles")
      .select(selectCols, { count: "exact" })
      .eq("organization_id", resolvedVendorId);

    if (selectedBranchId) {
      q = q.eq("branch_id", selectedBranchId);
    }

    const statuses = opts.includeDraftStatus
      ? ALL_ADMIN_VISIBLE_VEHICLE_STATUSES
      : ACTIVE_VEHICLE_APPROVAL_STATUSES;

    if (typeof q.in === "function") {
      q = q.in("status", statuses);
    } else if (typeof q.neq === "function") {
      q = q.neq("status", "deleted");
    }

    if (opts.withExtendedCols && typeof q.or === "function") {
      q = q.or("is_deleted.is.null,is_deleted.eq.false");
    }

    return q.order("created_at", { ascending: false }).range(from, to);
  };

  const buildStatusCountQuery = (
    statusVal: (typeof ALL_ADMIN_VISIBLE_VEHICLE_STATUSES)[number],
    includeIsDeleted = true,
  ) => {
    let q = supabase
      .from("vehicles")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", resolvedVendorId)
      .eq("status", statusVal);

    if (selectedBranchId) {
      q = q.eq("branch_id", selectedBranchId);
    }

    if (includeIsDeleted && typeof q.or === "function") {
      q = q.or("is_deleted.is.null,is_deleted.eq.false");
    }

    return q;
  };

  const [
    limitInfo,
    canUseAi,
    vehiclesResPrimary,
    approvedCountRes,
    pendingCountRes,
    suspendedCountRes,
    rejectedCountRes,
    draftCountRes,
  ] = await Promise.all([
    getVehicleLimitInfo(resolvedVendorId, selectedBranchId),
    organizationHasFeature(resolvedVendorId, "aiSeoContent"),
    buildVehicleListQuery({ withExtendedCols: true, includeDraftStatus: true }),
    buildStatusCountQuery("approved", true),
    buildStatusCountQuery("pending", true),
    buildStatusCountQuery("suspended", true),
    buildStatusCountQuery("rejected", true),
    buildStatusCountQuery("draft", true),
  ]);

  let vehiclesRes = vehiclesResPrimary;
  if (vehiclesRes.error && isMissingEnumValueError(vehiclesRes.error)) {
    vehiclesRes = (await buildVehicleListQuery({
      withExtendedCols: true,
      includeDraftStatus: false,
    })) as unknown as typeof vehiclesRes;
  }

  if (vehiclesRes.error && isMissingSchemaError(vehiclesRes.error)) {
    const keepDraft = !isMissingEnumValueError(vehiclesRes.error);
    vehiclesRes = (await buildVehicleListQuery({
      withExtendedCols: false,
      includeDraftStatus: keepDraft,
    })) as unknown as typeof vehiclesRes;

    if (vehiclesRes.error && isMissingEnumValueError(vehiclesRes.error)) {
      vehiclesRes = (await buildVehicleListQuery({
        withExtendedCols: false,
        includeDraftStatus: false,
      })) as unknown as typeof vehiclesRes;
    }

    if (vehiclesRes.error && isMissingSchemaError(vehiclesRes.error)) {
      vehiclesRes = (await buildVehicleListQuery({
        withExtendedCols: false,
        includeDraftStatus: false,
        bareSelect: true,
      })) as unknown as typeof vehiclesRes;
    }
  }

  if (vehiclesRes.error) {
    throw new Error(
      `Failed to fetch vendor vehicles: ${vehiclesRes.error.message}`,
    );
  }

  const vehiclesData = vehiclesRes.data as unknown as Array<Record<string, unknown>> | null;
  const totalCount = vehiclesRes.count ?? 0;

  let approvedCount = approvedCountRes.count ?? 0;
  let pendingCount = pendingCountRes.count ?? 0;
  let suspendedCount = suspendedCountRes.count ?? 0;
  let rejectedCount = rejectedCountRes.count ?? 0;
  let draftCount = draftCountRes.error ? 0 : (draftCountRes.count ?? 0);

  if (
    approvedCountRes.error ||
    pendingCountRes.error ||
    suspendedCountRes.error ||
    rejectedCountRes.error
  ) {
    const [a2, p2, s2, r2, d2] = await Promise.all([
      buildStatusCountQuery("approved", false),
      buildStatusCountQuery("pending", false),
      buildStatusCountQuery("suspended", false),
      buildStatusCountQuery("rejected", false),
      buildStatusCountQuery("draft", false),
    ]);
    approvedCount = a2.count ?? 0;
    pendingCount = p2.count ?? 0;
    suspendedCount = s2.count ?? 0;
    rejectedCount = r2.count ?? 0;
    draftCount = d2.error ? 0 : (d2.count ?? 0);
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";

async function mapRawVehicleRow(
  supabase: ReturnType<typeof createAdminClient>,
  supabaseUrl: string,
  raw: Record<string, unknown>,
): Promise<AdminFleetVehicle> {
  const rawImages = Array.isArray(raw.vehicle_images)
    ? (raw.vehicle_images as Array<{
        id?: string;
        storage_path: string;
        alt_text?: string | null;
        sort_order?: number | null;
        approved?: boolean | null;
      }>)
    : [];
  const resolvedImages = await resolveAdminVehicleImages(supabase, rawImages);
  const rawFeatures = Array.isArray(raw.vehicle_features)
    ? (raw.vehicle_features as Array<{ feature?: string }>)
        .map((f) => f.feature)
        .filter((f): f is string => Boolean(f))
    : [];

  const category = String(raw.category ?? "Sedan");
  const thumbnailUrl =
    resolvedImages[0]?.url ||
    resolveVehicleImage(
      supabaseUrl,
      rawImages as unknown as VehicleImageRecord[],
      category,
    );

  return {
    id: String(raw.id),
    slug: String(raw.slug ?? ""),
    organization_id: String(raw.organization_id),
    branch_id: String(raw.branch_id),
    title: String(raw.title ?? ""),
    make: String(raw.make ?? ""),
    model: String(raw.model ?? ""),
    year: Number(raw.year ?? new Date().getFullYear()),
    seats: Number(raw.seats ?? 5),
    fuel: String(raw.fuel ?? "Petrol"),
    transmission: String(raw.transmission ?? "Automatic"),
    category,
    price_per_day_aud: Number(raw.price_per_day_aud ?? 0),
    offer_price_aud:
      raw.offer_price_aud != null ? Number(raw.offer_price_aud) : null,
    offer_label: raw.offer_label ? String(raw.offer_label) : null,
    daily_distance_limit_km:
      raw.daily_distance_limit_km != null
        ? Number(raw.daily_distance_limit_km)
        : null,
    extra_distance_fee_aud:
      raw.extra_distance_fee_aud != null
        ? Number(raw.extra_distance_fee_aud)
        : null,
    instant_book: Boolean(raw.instant_book),
    vin: raw.vin ? String(raw.vin) : null,
    license_plate: raw.license_plate ? String(raw.license_plate) : null,
    color: raw.color ? String(raw.color) : null,
    hourly_rate_aud:
      raw.hourly_rate_aud != null ? Number(raw.hourly_rate_aud) : null,
    weekly_rate_aud:
      raw.weekly_rate_aud != null ? Number(raw.weekly_rate_aud) : null,
    monthly_rate_aud:
      raw.monthly_rate_aud != null ? Number(raw.monthly_rate_aud) : null,
    weekend_rate_aud:
      raw.weekend_rate_aud != null ? Number(raw.weekend_rate_aud) : null,
    notes: raw.notes ? String(raw.notes) : null,
    free_delivery: Boolean(raw.free_delivery),
    free_cancellation: Boolean(raw.free_cancellation),
    no_hidden_fees: Boolean(raw.no_hidden_fees),
    status: String(raw.status ?? "pending"),
    created_at: String(raw.created_at ?? ""),
    updated_at: String(raw.updated_at ?? raw.created_at ?? ""),
    suspended_at: raw.suspended_at ? String(raw.suspended_at) : null,
    branches: (raw.branches as AdminFleetVehicle["branches"]) ?? null,
    vehicle_images: resolvedImages,
    features: rawFeatures,
    thumbnailUrl,
  };
}

  const vehicles: AdminFleetVehicle[] = await Promise.all(
    (vehiclesData ?? []).map((raw) => mapRawVehicleRow(supabase, supabaseUrl, raw)),
  );

  let editVehicle: AdminFleetVehicle | null = null;
  if (input.editVehicleId && uuidSchema.safeParse(input.editVehicleId).success) {
    editVehicle = vehicles.find((v) => v.id === input.editVehicleId) ?? null;

    // If the target vehicle is on another page (but belongs to this vendor & optional locked branch), fetch it securely
    if (!editVehicle) {
      const runTargetQuery = (includeDraftStatus: boolean) => {
        let q = supabase
          .from("vehicles")
          .select(
            "*, branches(id, name, city, state, suburb, status), vehicle_images(id, storage_path, alt_text, approved, sort_order), vehicle_features(feature)",
          )
          .eq("id", input.editVehicleId!)
          .eq("organization_id", resolvedVendorId);

        if (lockedBranch) {
          q = q.eq("branch_id", lockedBranch.id);
        }

        if (includeDraftStatus) {
          return q
            .in("status", ALL_ADMIN_VISIBLE_VEHICLE_STATUSES)
            .or("is_deleted.is.null,is_deleted.eq.false")
            .maybeSingle();
        }

        return applyActiveVehicleFilter(q, { includeIsDeletedCheck: true }).maybeSingle();
      };

      let targetRes = await runTargetQuery(true);
      if (targetRes.error && isMissingEnumValueError(targetRes.error)) {
        targetRes = (await runTargetQuery(false)) as unknown as typeof targetRes;
      }

      if (targetRes.data) {
        editVehicle = await mapRawVehicleRow(
          supabase,
          supabaseUrl,
          targetRes.data as Record<string, unknown>,
        );
      }
    }
  }

  return {
    entryMode,
    vendor: {
      id: String(org.id),
      name: String(org.name ?? ""),
      slug: String(org.slug ?? ""),
      status: String(org.status ?? "pending"),
      abn: String(org.abn ?? ""),
      created_at: String(org.created_at ?? ""),
    },
    lockedBranch,
    selectedBranchId,
    branches,
    limitInfo,
    canUseAi,
    counts: {
      total: Math.max(
        approvedCount + pendingCount + suspendedCount + rejectedCount + draftCount,
        totalCount,
      ),
      approved: approvedCount,
      pending: pendingCount,
      suspended: suspendedCount,
      rejected: rejectedCount,
    },
    vehicles,
    totalCount,
    page,
    pageSize,
    editVehicle,
  };
}
