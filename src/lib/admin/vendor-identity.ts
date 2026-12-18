import { revalidatePath } from "next/cache";
import { safeRevalidateTag } from "@/lib/cache/safe-cache";

/**
 * Canonical column selection for vendor organization identity across
 * /admin/billing, /admin/vendors, and /admin/subscriptions.
 * Every admin view MUST source the vendor display name from organizations.name
 * via resolveCanonicalVendorIdentity so the pages can never disagree.
 */
export const CANONICAL_VENDOR_IDENTITY_SELECT = "id, name, status" as const;

export type CanonicalVendorStatus =
  | "pending"
  | "approved"
  | "suspended"
  | "rejected"
  | "unknown";

export interface RawVendorIdentity {
  id?: string | null;
  name?: string | null;
  status?: string | null;
}

export interface CanonicalVendorIdentity {
  vendorId: string | null;
  vendorName: string;
  vendorStatus: CanonicalVendorStatus;
}

const KNOWN_VENDOR_STATUSES = new Set<CanonicalVendorStatus>([
  "pending",
  "approved",
  "suspended",
  "rejected",
]);

function normalizeVendorStatus(raw: string | null | undefined): CanonicalVendorStatus {
  const normalized = (raw ?? "").trim().toLowerCase() as CanonicalVendorStatus;
  return KNOWN_VENDOR_STATUSES.has(normalized) ? normalized : "unknown";
}

/**
 * Resolves the canonical vendor identity from a joined or direct `organizations` row.
 * Handles both PostgREST object and single-element array join shapes cleanly.
 */
export function resolveCanonicalVendorIdentity(
  org: RawVendorIdentity | RawVendorIdentity[] | null | undefined,
): CanonicalVendorIdentity {
  const record = Array.isArray(org) ? org[0] : org;
  const trimmedName = record?.name?.trim();

  return {
    vendorId: record?.id ?? null,
    vendorName: trimmedName && trimmedName.length > 0 ? trimmedName : "Unknown",
    vendorStatus: normalizeVendorStatus(record?.status),
  };
}

export type BillingSourceKind =
  | "stripe_verified"
  | "manual_offline"
  | "unlinked_local";

export interface BillingSourceClassification {
  kind: BillingSourceKind;
  label: string;
  isStripeBacked: boolean;
}

/**
 * Truthfully classifies whether a subscription row is backed by a real Stripe
 * subscription, assigned manually/offline by an owner, or an unlinked local DB flag
 * (e.g. legacy row with payment_source='stripe' default but NULL stripe_subscription_id).
 */
export function classifyBillingSource(input: {
  paymentSource?: string | null;
  stripeSubscriptionId?: string | null;
}): BillingSourceClassification {
  const stripeSubId = input.stripeSubscriptionId?.trim() ?? "";
  const isRealStripeSubId = stripeSubId.startsWith("sub_");

  if (isRealStripeSubId) {
    return {
      kind: "stripe_verified",
      label: "Stripe",
      isStripeBacked: true,
    };
  }

  if (input.paymentSource === "manual_offline") {
    return {
      kind: "manual_offline",
      label: "Manual / Admin",
      isStripeBacked: false,
    };
  }

  return {
    kind: "unlinked_local",
    label: "Local (no Stripe ID)",
    isStripeBacked: false,
  };
}

/**
 * Invalidates every admin cache tag & path that displays vendor names,
 * vendor approval statuses, or subscription records so /admin/billing,
 * /admin/vendors, and /admin/subscriptions stay synchronized after any mutation.
 */
export function invalidateAdminVendorAndBillingCaches(organizationId?: string): void {
  safeRevalidateTag("admin-billing");
  safeRevalidateTag("admin-vendors");
  safeRevalidateTag("admin-subscriptions");
  safeRevalidateTag("vendors");
  safeRevalidateTag("subscriptions");
  if (organizationId) {
    safeRevalidateTag(`vendor-metrics-${organizationId}`);
  }
  try {
    revalidatePath("/admin/billing");
    revalidatePath("/admin/vendors");
    revalidatePath("/admin/subscriptions");
  } catch {
    // Non-fatal in unit test / non-request contexts
  }
}
