import { z } from "zod";

export const BRANCH_LIFECYCLE_STATUSES = [
  "pending",
  "approved",
  "suspended",
  "rejected",
  "deleted",
] as const;

export type BranchLifecycleStatus = (typeof BRANCH_LIFECYCLE_STATUSES)[number];

export const VEHICLE_LIFECYCLE_STATUSES = [
  "pending",
  "approved",
  "suspended",
  "rejected",
  "deleted",
] as const;

export type VehicleLifecycleStatus = (typeof VEHICLE_LIFECYCLE_STATUSES)[number];

export const GHOST_PLAN_CODES = ["business", "enterprise"] as const;

export function isAssignableAdminPlanCode(
  code: string | null | undefined,
  contactSales?: boolean | null,
): boolean {
  if (!code) return false;
  if (contactSales === true) return false;
  return !(GHOST_PLAN_CODES as readonly string[]).includes(code.trim().toLowerCase());
}

const optionalExpiryDateSchema = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((val) => {
    if (val === undefined || val === null) return null;
    const trimmed = val.trim();
    return trimmed.length === 0 ? null : trimmed;
  })
  .refine(
    (val) => {
      if (val === null) return true;
      if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
        const parsed = new Date(`${val}T23:59:59.999Z`);
        return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(val);
      }
      const parsed = new Date(val);
      return !Number.isNaN(parsed.getTime());
    },
    { message: "Please provide a valid expiry date (YYYY-MM-DD)." },
  );

export const assignBranchPlanSchema = z.object({
  branchId: z.string().uuid("Invalid branch ID"),
  planCode: z
    .string()
    .trim()
    .min(1, "Plan code is required")
    .max(64, "Plan code is too long"),
  endDate: optionalExpiryDateSchema.optional().default(null),
});

export const updateBranchStatusSchema = z.object({
  branchId: z.string().uuid("Invalid branch ID"),
  newStatus: z.enum(BRANCH_LIFECYCLE_STATUSES, {
    message: "Invalid branch status. Allowed: pending, approved, suspended, rejected, deleted.",
  }),
  force: z.boolean().optional().default(false),
});

export const updateVehicleStatusSchema = z.object({
  vehicleId: z.string().uuid("Invalid vehicle ID"),
  newStatus: z.enum(VEHICLE_LIFECYCLE_STATUSES, {
    message: "Invalid vehicle status. Allowed: pending, approved, suspended, rejected, deleted.",
  }),
});

export const AUSTRALIAN_STATE_CODES = [
  "NSW",
  "VIC",
  "QLD",
  "WA",
  "SA",
  "TAS",
  "ACT",
  "NT",
] as const;

export type AustralianStateCode = (typeof AUSTRALIAN_STATE_CODES)[number];

export const INITIAL_ADMIN_STATUSES = ["approved", "pending"] as const;
export type InitialAdminStatus = (typeof INITIAL_ADMIN_STATUSES)[number];

export const createVendorOrgSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Vendor name must be at least 2 characters")
    .max(120, "Vendor name must be 120 characters or fewer"),
  billingEmail: z
    .string()
    .trim()
    .toLowerCase()
    .email("Please enter a valid vendor email address"),
  abn: z
    .string()
    .optional()
    .default("")
    .transform((val) => val.replace(/[\s-]+/g, "").trim())
    .refine((val) => val === "" || /^\d{11}$/.test(val), {
      message: "ABN must be exactly 11 digits",
    }),
  phone: z.string().trim().max(40, "Phone number is too long").optional().default(""),
  status: z.enum(INITIAL_ADMIN_STATUSES).optional().default("approved"),
});

export const createVendorBranchSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Branch name must be at least 2 characters")
    .max(120, "Branch name must be 120 characters or fewer"),
  city: z
    .string()
    .trim()
    .min(2, "Branch city / location is required")
    .max(80, "Branch city / location is too long"),
  state: z.enum(AUSTRALIAN_STATE_CODES, {
    message: "Please select a valid Australian state or territory",
  }),
  address: z
    .string()
    .trim()
    .min(5, "Branch physical address is required")
    .max(240, "Branch address is too long"),
  phone: z.string().trim().max(40, "Branch phone is too long").optional().default(""),
  status: z.enum(INITIAL_ADMIN_STATUSES).optional().default("approved"),
});

export const createVendorAndBranchSchema = z.object({
  orgData: createVendorOrgSchema,
  branchData: createVendorBranchSchema,
  planCode: z
    .string()
    .trim()
    .min(1, "Please select a subscription plan")
    .max(64, "Plan code is too long"),
  endDate: optionalExpiryDateSchema.optional().default(null),
});

export type CreateVendorOrgInput = z.input<typeof createVendorOrgSchema>;
export type CreateVendorBranchInput = z.input<typeof createVendorBranchSchema>;
export type CreateVendorAndBranchInput = z.input<typeof createVendorAndBranchSchema>;

export const softDeleteVehicleSchema = z.object({
  vehicleId: z.string().uuid("Invalid vehicle ID"),
});

export interface AdminActionResponse<T = unknown> {
  success: boolean;
  message: string;
  data?: T;
  requiresConfirmation?: boolean;
  warning?: string;
}
