"use client";

import { useState, useMemo, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Search,
  Building2,
  MoreHorizontal,
  CheckCircle2,
  PauseCircle,
  XCircle,
  Trash2,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  CreditCard,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { ActionButton } from "@/components/admin/action-button";
import { formatAustralianDate } from "@/lib/date-utils";
import {
  assignBranchPlanAction,
  updateBranchStatusAction,
} from "../lifecycle-actions";
import type { BranchLifecycleStatus } from "@/lib/validation/admin-panel";

export interface PlanOption {
  code: string;
  name: string;
  vehicleLimit: number | null;
}

export interface VendorBranchRow {
  id: string;
  name: string;
  city: string;
  state: string;
  status: string;
  planCode: string | null;
  paymentSource?: string | null;
  activeVehicleCount: number;
}

export interface VendorRow {
  id: string;
  name: string;
  slug: string;
  abn: string;
  billing_email: string;
  phone: string;
  owner: string;
  branchCount: number;
  status: string;
  created_at: string;
  suspended_at: string | null;
  branches: VendorBranchRow[];
}

interface AdminVendorsTableProps {
  data: VendorRow[];
  plans: PlanOption[];
  statusFilter: string;
  initialEmailQuery?: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  moderateVendor: (action: string, vendorId: string, reason: string) => Promise<any>;
}

function getStatusBadgeClass(status: string): string {
  switch (status) {
    case "approved":
      return "bg-emerald-50 text-emerald-700 border-emerald-200";
    case "pending":
      return "bg-amber-50 text-amber-800 border-amber-200";
    case "suspended":
    case "rejected":
      return "bg-red-50 text-red-700 border-red-200";
    case "deleted":
    case "archived":
      return "bg-slate-900 text-white border-slate-900";
    default:
      return "bg-slate-100 text-slate-600 border-slate-200";
  }
}

function getStatusDotClass(status: string): string {
  switch (status) {
    case "approved":
      return "bg-emerald-500";
    case "pending":
      return "bg-amber-500";
    case "suspended":
    case "rejected":
      return "bg-red-500";
    case "deleted":
    case "archived":
      return "bg-slate-300";
    default:
      return "bg-slate-400";
  }
}

export function AdminVendorsTable({
  data,
  plans,
  statusFilter,
  initialEmailQuery = "",
  moderateVendor,
}: AdminVendorsTableProps) {
  const router = useRouter();
  const [search, setSearch] = useState(initialEmailQuery);
  const [expandedVendorIds, setExpandedVendorIds] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const v of data) {
      if (v.branches.length > 0) initial[v.id] = true;
    }
    return initial;
  });
  const [selectedPlanByBranch, setSelectedPlanByBranch] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const v of data) {
      for (const b of v.branches) {
        if (b.planCode) initial[b.id] = b.planCode;
      }
    }
    return initial;
  });
  const [paymentSourceByBranch, setPaymentSourceByBranch] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const v of data) {
      for (const b of v.branches) {
        if (b.paymentSource) initial[b.id] = b.paymentSource;
      }
    }
    return initial;
  });
  const [busyBranchId, setBusyBranchId] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const [deleteWarning, setDeleteWarning] = useState<{
    branchId: string;
    branchName: string;
    message: string;
    activeVehicleCount?: number;
    hasActiveSubscription?: boolean;
  } | null>(null);

  const filteredData = useMemo(() => {
    if (!search.trim()) return data;
    const q = search.toLowerCase();
    return data.filter(
      (v) =>
        v.billing_email.toLowerCase().includes(q) ||
        v.name.toLowerCase().includes(q) ||
        v.abn.toLowerCase().includes(q) ||
        v.phone?.toLowerCase().includes(q) ||
        v.owner.toLowerCase().includes(q),
    );
  }, [data, search]);

  const toggleExpand = (vendorId: string) => {
    setExpandedVendorIds((prev) => ({ ...prev, [vendorId]: !prev[vendorId] }));
  };

  const handleAssignPlan = async (branch: VendorBranchRow) => {
    const chosenPlan = selectedPlanByBranch[branch.id] ?? branch.planCode ?? plans[0]?.code;
    if (!chosenPlan) {
      toast.error("Please select a plan first.");
      return;
    }
    setBusyBranchId(branch.id);
    try {
      const res = await assignBranchPlanAction(branch.id, chosenPlan);
      if (res.success) {
        setSelectedPlanByBranch((prev) => ({ ...prev, [branch.id]: chosenPlan }));
        setPaymentSourceByBranch((prev) => ({ ...prev, [branch.id]: "manual_offline" }));
        toast.success(res.message);
        startTransition(() => router.refresh());
      } else {
        toast.error(res.message);
      }
    } catch {
      toast.error("Failed to assign plan.");
    } finally {
      setBusyBranchId(null);
    }
  };

  const handleBranchStatusChange = async (
    branch: VendorBranchRow,
    newStatus: BranchLifecycleStatus,
    force = false,
  ) => {
    setBusyBranchId(branch.id);
    try {
      const res = await updateBranchStatusAction(branch.id, newStatus, { force });
      if (res.requiresConfirmation) {
        setDeleteWarning({
          branchId: branch.id,
          branchName: branch.name,
          message:
            res.warning ||
            "This branch has active vehicles/subscriptions. Please suspend or transfer them first.",
          activeVehicleCount: res.data?.activeVehicleCount,
          hasActiveSubscription: res.data?.hasActiveSubscription,
        });
        return;
      }
      if (res.success) {
        toast.success(res.message);
        setDeleteWarning(null);
        startTransition(() => router.refresh());
      } else {
        toast.error(res.message);
      }
    } catch {
      toast.error("Failed to update branch status.");
    } finally {
      setBusyBranchId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Search by Email / Vendor */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <input
            type="search"
            aria-label="Search vendors by email"
            placeholder="Search vendors by email, name, owner, or ABN..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-lg border border-border bg-background pl-10 pr-4 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
          />
        </div>
        <span className="text-xs text-muted-foreground">
          Showing {filteredData.length} vendor{filteredData.length === 1 ? "" : "s"}
        </span>
      </div>

      {filteredData.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-12 text-center shadow-xs">
          <p className="text-muted-foreground font-medium">
            No {statusFilter === "all" ? "" : `${statusFilter} `}vendors found.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredData.map((vendor) => {
            const isExpanded = Boolean(expandedVendorIds[vendor.id]);
            return (
              <div
                key={vendor.id}
                data-testid={`vendor-card-${vendor.id}`}
                className="rounded-2xl border border-border bg-card shadow-xs overflow-hidden"
              >
                {/* Vendor Summary Row */}
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 p-5 border-b border-border/60">
                  <div className="flex items-start gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => toggleExpand(vendor.id)}
                      aria-label={`Toggle branches for ${vendor.name}`}
                      className="mt-0.5 rounded-lg p-1 text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
                    >
                      {isExpanded ? (
                        <ChevronDown className="h-4 w-4" />
                      ) : (
                        <ChevronRight className="h-4 w-4" />
                      )}
                    </button>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-base text-foreground truncate">
                          {vendor.name}
                        </span>
                        <Badge
                          variant="outline"
                          className={`uppercase text-[11px] font-bold ${getStatusBadgeClass(vendor.status)}`}
                        >
                          {vendor.status}
                        </Badge>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        <span>Email: <strong className="text-foreground/80">{vendor.billing_email || "Not provided"}</strong></span>
                        <span>Owner: {vendor.owner}</span>
                        <span>ABN: {vendor.abn}</span>
                        <span>Joined: {formatAustralianDate(vendor.created_at)}</span>
                        <span className="inline-flex items-center gap-1">
                          <Building2 className="h-3.5 w-3.5" />
                          {vendor.branchCount} {vendor.branchCount === 1 ? "branch" : "branches"}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Vendor Moderation Controls (preserved) */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {vendor.status === "pending" && (
                      <>
                        <ActionButton
                          action={moderateVendor.bind(null, "approve", vendor.id, "Approved from admin dashboard")}
                          label="Approve Vendor"
                          loadingLabel="Approving"
                          className="bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg px-3 text-xs h-8"
                        />
                        <ActionButton
                          action={moderateVendor.bind(null, "reject", vendor.id, "Rejected from admin dashboard")}
                          label="Reject"
                          loadingLabel="Rejecting"
                          variant="outline"
                          className="text-red-600 border-red-200 hover:bg-red-50 rounded-lg px-3 text-xs h-8"
                        />
                      </>
                    )}
                    {vendor.status === "approved" && (
                      <ActionButton
                        action={moderateVendor.bind(null, "suspend", vendor.id, "Suspended from admin dashboard")}
                        label="Suspend Vendor"
                        loadingLabel="Suspending"
                        variant="outline"
                        className="text-amber-700 border-amber-200 hover:bg-amber-50 rounded-lg px-3 text-xs h-8"
                      />
                    )}
                    {(vendor.status === "suspended" || vendor.status === "rejected") && (
                      <ActionButton
                        action={moderateVendor.bind(null, "restore", vendor.id, "Restored from admin dashboard")}
                        label="Restore Vendor"
                        loadingLabel="Restoring"
                        className="bg-slate-800 hover:bg-slate-900 text-white rounded-lg px-3 text-xs h-8"
                      />
                    )}
                    <Link href={`/admin/audit?type=vendor&id=${vendor.id}`}>
                      <Button variant="ghost" size="sm" className="h-8 text-xs">
                        Audit
                      </Button>
                    </Link>
                  </div>
                </div>

                {/* Branch Lifecycle & Dynamic Plan Assignment Table */}
                {isExpanded && (
                  <div className="bg-muted/20 p-4">
                    {vendor.branches.length === 0 ? (
                      <p className="text-sm text-muted-foreground py-3 px-2">
                        No branches registered for this vendor yet.
                      </p>
                    ) : (
                      <div className="overflow-x-auto rounded-xl border border-border bg-background">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="border-b border-border bg-muted/40 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                              <th className="px-4 py-3">Branch</th>
                              <th className="px-4 py-3">Status</th>
                              <th className="px-4 py-3">Active Vehicles</th>
                              <th className="px-4 py-3">Subscription Plan</th>
                              <th className="px-4 py-3 text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border/70">
                            {vendor.branches.map((branch) => {
                              const currentPlanValue =
                                selectedPlanByBranch[branch.id] ??
                                branch.planCode ??
                                plans[0]?.code ??
                                "";
                              const isBusy = busyBranchId === branch.id;
                              const isDeleted =
                                branch.status === "deleted" || branch.status === "archived";

                              return (
                                <tr
                                  key={branch.id}
                                  data-testid={`branch-row-${branch.id}`}
                                  className="hover:bg-muted/20 transition-colors"
                                >
                                  <td className="px-4 py-3">
                                    <div className="font-medium text-foreground">{branch.name}</div>
                                    <div className="text-xs text-muted-foreground">
                                      {branch.city}, {branch.state}
                                    </div>
                                  </td>
                                  <td className="px-4 py-3">
                                    <Badge
                                      variant="outline"
                                      data-testid={`branch-status-badge-${branch.id}`}
                                      className={`capitalize text-xs font-semibold inline-flex items-center gap-1.5 ${getStatusBadgeClass(branch.status)}`}
                                    >
                                      <span
                                        aria-hidden="true"
                                        className={`h-2 w-2 rounded-full ${getStatusDotClass(branch.status)}`}
                                      />
                                      {branch.status}
                                    </Badge>
                                  </td>
                                  <td className="px-4 py-3 text-muted-foreground tabular-nums">
                                    {branch.activeVehicleCount}
                                  </td>
                                  <td className="px-4 py-3">
                                    <div className="flex items-center gap-2 max-w-xs">
                                      <Select
                                        value={currentPlanValue}
                                        onValueChange={(val) => {
                                          if (typeof val === "string") {
                                            setSelectedPlanByBranch((prev) => ({
                                              ...prev,
                                              [branch.id]: val,
                                            }));
                                          }
                                        }}
                                        disabled={isBusy || isDeleted || plans.length === 0}
                                      >
                                        <SelectTrigger
                                          aria-label={`Select plan for ${branch.name}`}
                                          className="h-8 text-xs min-w-[130px]"
                                        >
                                          <SelectValue placeholder="Select plan" />
                                        </SelectTrigger>
                                        <SelectContent>
                                          {plans.map((plan) => (
                                            <SelectItem key={plan.code} value={plan.code}>
                                              {plan.name}
                                              {plan.vehicleLimit != null
                                                ? ` (${plan.vehicleLimit} cars)`
                                                : " (Unlimited)"}
                                            </SelectItem>
                                          ))}
                                        </SelectContent>
                                      </Select>
                                      <Button
                                        type="button"
                                        size="sm"
                                        variant="outline"
                                        disabled={isBusy || isDeleted || !currentPlanValue}
                                        onClick={() => handleAssignPlan(branch)}
                                        className="h-8 px-2.5 text-xs shrink-0"
                                      >
                                        <CreditCard className="h-3.5 w-3.5 mr-1" />
                                        Assign Plan
                                      </Button>
                                    </div>
                                    {(paymentSourceByBranch[branch.id] ?? branch.paymentSource) === "manual_offline" && (
                                      <div className="mt-1">
                                        <span className="inline-flex items-center rounded-md bg-blue-50 border border-blue-200 px-1.5 py-0.5 text-[10px] font-medium text-blue-700">
                                          Manual / Offline
                                        </span>
                                      </div>
                                    )}
                                  </td>
                                  <td className="px-4 py-3 text-right">
                                    <DropdownMenu>
                                      <DropdownMenuTrigger
                                        disabled={isBusy}
                                        aria-label={`Branch actions for ${branch.name}`}
                                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground transition-colors disabled:opacity-50"
                                      >
                                        <MoreHorizontal className="h-4 w-4" />
                                      </DropdownMenuTrigger>
                                      <DropdownMenuContent align="end">
                                        <DropdownMenuItem
                                          onClick={() =>
                                            handleBranchStatusChange(branch, "approved")
                                          }
                                        >
                                          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                                          Approve
                                        </DropdownMenuItem>
                                        <DropdownMenuItem
                                          onClick={() =>
                                            handleBranchStatusChange(branch, "suspended")
                                          }
                                        >
                                          <PauseCircle className="h-4 w-4 text-amber-600" />
                                          Suspend
                                        </DropdownMenuItem>
                                        <DropdownMenuItem
                                          onClick={() =>
                                            handleBranchStatusChange(branch, "rejected")
                                          }
                                        >
                                          <XCircle className="h-4 w-4 text-red-600" />
                                          Reject
                                        </DropdownMenuItem>
                                        <DropdownMenuSeparator />
                                        <DropdownMenuItem
                                          variant="destructive"
                                          onClick={() =>
                                            handleBranchStatusChange(branch, "deleted")
                                          }
                                        >
                                          <Trash2 className="h-4 w-4" />
                                          Delete
                                        </DropdownMenuItem>
                                      </DropdownMenuContent>
                                    </DropdownMenu>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Active Vehicles / Subscriptions Delete Warning Modal */}
      <Dialog
        open={Boolean(deleteWarning)}
        onOpenChange={(open) => {
          if (!open) setDeleteWarning(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-amber-700">
              <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0" />
              Cannot Delete Active Branch
            </DialogTitle>
            <DialogDescription className="pt-2 text-sm text-foreground/80">
              {deleteWarning?.message}
            </DialogDescription>
          </DialogHeader>
          {deleteWarning && (
            <div className="rounded-lg bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900 space-y-1">
              <p>
                <strong>Branch:</strong> {deleteWarning.branchName}
              </p>
              {typeof deleteWarning.activeVehicleCount === "number" && (
                <p>
                  <strong>Active Vehicles:</strong> {deleteWarning.activeVehicleCount}
                </p>
              )}
              {deleteWarning.hasActiveSubscription && (
                <p>
                  <strong>Subscription:</strong> Active subscription attached
                </p>
              )}
            </div>
          )}
          <DialogFooter className="gap-2 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteWarning(null)}
            >
              Cancel
            </Button>
            {deleteWarning && (
              <Button
                type="button"
                className="bg-amber-600 hover:bg-amber-700 text-white"
                onClick={() => {
                  const target = data
                    .flatMap((v) => v.branches)
                    .find((b) => b.id === deleteWarning.branchId);
                  if (target) {
                    handleBranchStatusChange(target, "suspended");
                  }
                }}
              >
                Suspend Branch Instead
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
