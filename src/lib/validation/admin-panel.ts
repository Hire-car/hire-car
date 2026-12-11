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

export const assignBranchPlanSchema = z.object({
  branchId: z.string().uuid("Invalid branch ID"),
  planCode: z
    .string()
    .trim()
    .min(1, "Plan code is required")
    .max(64, "Plan code is too long"),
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
