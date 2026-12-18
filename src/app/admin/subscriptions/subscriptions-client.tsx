"use client";

import { useState, useMemo, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Search,
  Building2,
  ChevronDown,
  ChevronRight,
  CreditCard,
  Calendar,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { assignBranchPlanAction } from "../lifecycle-actions";
import type { PlanOption } from "./create-vendor-branch-modal";

export interface SubscriptionBranchRow {
  id: string;
  name: string;
  city: string;
  state: string;
  status: string;
  planCode: string | null;
  currentPeriodEnd?: string | null;
}

function toDateInputValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toISOString().slice(0, 10);
}

function formatExpiryLabel(iso: string | null | undefined): {
  label: string;
  isExpired: boolean;
} {
  if (!iso) {
    return { label: "Active indefinitely", isExpired: false };
  }
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return { label: "Active indefinitely", isExpired: false };
  }
  const formatted = parsed.toLocaleDateString("en-AU", { timeZone: "UTC" });
  const isExpired = parsed.getTime() <= Date.now();
  return {
    label: isExpired ? `Expired ${formatted}` : `Expires ${formatted}`,
    isExpired,
  };
}

export interface SubscriptionVendorRow {
  id: string;
  name: string;
  abn: string;
  billing_email: string;
  status: string;
  branches: SubscriptionBranchRow[];
}

interface AdminSubscriptionsClientProps {
  vendors: SubscriptionVendorRow[];
  plans: PlanOption[];
}

function getBranchStatusBadgeClass(status: string): string {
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

export function AdminSubscriptionsClient({
  vendors,
  plans,
}: AdminSubscriptionsClientProps) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [, startTransition] = useTransition();
  const [busyBranchId, setBusyBranchId] = useState<string | null>(null);

  const planNameByCode = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of plans) {
      map.set(p.code, p.name);
    }
    return map;
  }, [plans]);

  const [expandedVendorIds, setExpandedVendorIds] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const v of vendors) {
      if (v.branches.length > 0) initial[v.id] = true;
    }
    return initial;
  });

  const [selectedPlanByBranch, setSelectedPlanByBranch] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const v of vendors) {
      for (const b of v.branches) {
        if (b.planCode) initial[b.id] = b.planCode;
      }
    }
    return initial;
  });

  const [currentPlanByBranch, setCurrentPlanByBranch] = useState<Record<string, string | null>>(
    () => {
      const initial: Record<string, string | null> = {};
      for (const v of vendors) {
        for (const b of v.branches) {
          initial[b.id] = b.planCode;
        }
      }
      return initial;
    },
  );

  const [selectedEndDateByBranch, setSelectedEndDateByBranch] = useState<Record<string, string>>(
    () => {
      const initial: Record<string, string> = {};
      for (const v of vendors) {
        for (const b of v.branches) {
          initial[b.id] = toDateInputValue(b.currentPeriodEnd);
        }
      }
      return initial;
    },
  );

  const [currentPeriodEndByBranch, setCurrentPeriodEndByBranch] = useState<
    Record<string, string | null>
  >(() => {
    const initial: Record<string, string | null> = {};
    for (const v of vendors) {
      for (const b of v.branches) {
        initial[b.id] = b.currentPeriodEnd ?? null;
      }
    }
    return initial;
  });

  const filteredVendors = useMemo(() => {
    if (!search.trim()) return vendors;
    const q = search.toLowerCase();
    return vendors.filter(
      (v) =>
        v.name.toLowerCase().includes(q) ||
        v.billing_email.toLowerCase().includes(q) ||
        (v.abn ?? "").toLowerCase().includes(q) ||
        v.branches.some(
          (b) =>
            b.name.toLowerCase().includes(q) ||
            b.city.toLowerCase().includes(q) ||
            b.state.toLowerCase().includes(q),
        ),
    );
  }, [vendors, search]);

  const toggleExpand = (vendorId: string) => {
    setExpandedVendorIds((prev) => ({ ...prev, [vendorId]: !prev[vendorId] }));
  };

  const handleAssign = async (branch: SubscriptionBranchRow) => {
    const chosenPlan =
      selectedPlanByBranch[branch.id] ??
      currentPlanByBranch[branch.id] ??
      branch.planCode ??
      plans[0]?.code;

    if (!chosenPlan) {
      toast.error("Please select a plan first.");
      return;
    }

    const rawEndDate = selectedEndDateByBranch[branch.id]?.trim() || "";
    const endDateArg = rawEndDate.length > 0 ? rawEndDate : null;

    setBusyBranchId(branch.id);
    try {
      const res = await assignBranchPlanAction(branch.id, chosenPlan, endDateArg);
      if (res.success) {
        setSelectedPlanByBranch((prev) => ({ ...prev, [branch.id]: chosenPlan }));
        setCurrentPlanByBranch((prev) => ({ ...prev, [branch.id]: chosenPlan }));
        const nextPeriodEnd =
          res.data && "currentPeriodEnd" in res.data
            ? (res.data.currentPeriodEnd ?? null)
            : endDateArg
              ? `${endDateArg}T23:59:59.999Z`
              : null;
        setCurrentPeriodEndByBranch((prev) => ({
          ...prev,
          [branch.id]: nextPeriodEnd,
        }));
        setSelectedEndDateByBranch((prev) => ({
          ...prev,
          [branch.id]: toDateInputValue(nextPeriodEnd),
        }));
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

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <input
            type="search"
            aria-label="Search vendors or branches"
            placeholder="Search vendors by name, email, ABN, or branch city..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-lg border border-border bg-background pl-10 pr-4 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
          />
        </div>
        <span className="text-xs text-muted-foreground">
          Showing {filteredVendors.length} vendor{filteredVendors.length === 1 ? "" : "s"}
        </span>
      </div>

      {filteredVendors.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-12 text-center shadow-xs">
          <p className="text-muted-foreground font-medium">No vendors or branches matched your search.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredVendors.map((vendor) => {
            const isExpanded = Boolean(expandedVendorIds[vendor.id]);
            return (
              <div
                key={vendor.id}
                data-testid={`subscription-vendor-${vendor.id}`}
                className="rounded-2xl border border-border bg-card shadow-xs overflow-hidden"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-5 border-b border-border/60">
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
                          className={`uppercase text-[11px] font-bold ${getBranchStatusBadgeClass(vendor.status)}`}
                        >
                          {vendor.status}
                        </Badge>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        <span>Email: {vendor.billing_email || "Not provided"}</span>
                        <span>ABN: {vendor.abn}</span>
                        <span className="inline-flex items-center gap-1">
                          <Building2 className="h-3.5 w-3.5" />
                          {vendor.branches.length}{" "}
                          {vendor.branches.length === 1 ? "branch" : "branches"}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {isExpanded && (
                  <div className="bg-muted/20 p-4">
                    {vendor.branches.length === 0 ? (
                      <p className="text-sm text-muted-foreground py-2 px-2">
                        No branches registered for this vendor yet.
                      </p>
                    ) : (
                      <div className="overflow-x-auto rounded-xl border border-border bg-background">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="border-b border-border bg-muted/40 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                              <th className="px-4 py-3">Branch</th>
                              <th className="px-4 py-3">Branch Status</th>
                              <th className="px-4 py-3">Current Plan</th>
                              <th className="px-4 py-3 text-right">Assign Plan</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border/70">
                            {vendor.branches.map((branch) => {
                              const activePlanCode =
                                branch.id in currentPlanByBranch
                                  ? currentPlanByBranch[branch.id]
                                  : branch.planCode;
                              const activePlanName = activePlanCode
                                ? planNameByCode.get(activePlanCode) ?? activePlanCode
                                : null;
                              const selectedPlanCode =
                                selectedPlanByBranch[branch.id] ??
                                activePlanCode ??
                                plans[0]?.code ??
                                "";
                              const activePeriodEnd =
                                branch.id in currentPeriodEndByBranch
                                  ? currentPeriodEndByBranch[branch.id]
                                  : (branch.currentPeriodEnd ?? null);
                              const expiryInfo = formatExpiryLabel(activePeriodEnd);
                              const selectedEndDate = selectedEndDateByBranch[branch.id] ?? "";
                              const isBusy = busyBranchId === branch.id;
                              const isDeleted =
                                branch.status === "deleted" || branch.status === "archived";

                              return (
                                <tr
                                  key={branch.id}
                                  data-testid={`subscription-branch-row-${branch.id}`}
                                  className="hover:bg-muted/20 transition-colors"
                                >
                                  <td className="px-4 py-3">
                                    <div className="font-medium text-foreground">{branch.name}</div>
                                    <div className="text-xs text-muted-foreground">
                                      {branch.city}
                                      {branch.state ? `, ${branch.state}` : ""}
                                    </div>
                                  </td>
                                  <td className="px-4 py-3">
                                    <Badge
                                      variant="outline"
                                      data-testid={`branch-status-badge-${branch.id}`}
                                      className={`capitalize text-xs font-semibold ${getBranchStatusBadgeClass(branch.status)}`}
                                    >
                                      {branch.status}
                                    </Badge>
                                  </td>
                                  <td className="px-4 py-3">
                                    {activePlanName ? (
                                      <div className="space-y-1">
                                        <Badge
                                          variant="outline"
                                          data-testid={`branch-current-plan-${branch.id}`}
                                          className="font-semibold text-xs bg-slate-100 text-slate-800 border-slate-200"
                                        >
                                          {activePlanName}
                                        </Badge>
                                        <div
                                          data-testid={`branch-plan-expiry-${branch.id}`}
                                          className={`text-[11px] font-medium ${
                                            expiryInfo.isExpired
                                              ? "text-red-600"
                                              : "text-muted-foreground"
                                          }`}
                                        >
                                          {expiryInfo.label}
                                        </div>
                                      </div>
                                    ) : (
                                      <span
                                        data-testid={`branch-current-plan-${branch.id}`}
                                        className="text-xs text-muted-foreground"
                                      >
                                        No plan
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-4 py-3">
                                    <div className="flex flex-col items-end gap-1.5">
                                      <div className="flex flex-wrap items-center justify-end gap-2">
                                        <Select
                                          value={selectedPlanCode}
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
                                            className="h-8 text-xs min-w-[140px]"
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

                                        <div className="flex items-center gap-1">
                                          <label
                                            htmlFor={`plan-expiry-date-${branch.id}`}
                                            className="sr-only"
                                          >
                                            Plan Expiry Date (Optional)
                                          </label>
                                          <div className="relative flex items-center">
                                            <Calendar className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-muted-foreground" />
                                            <input
                                              id={`plan-expiry-date-${branch.id}`}
                                              type="date"
                                              aria-label={`Plan Expiry Date (Optional) for ${branch.name}`}
                                              title="Plan Expiry Date (Optional) — Leave blank for lifetime access. Set a date to auto-expire the plan."
                                              data-testid={`plan-expiry-input-${branch.id}`}
                                              value={selectedEndDate}
                                              disabled={isBusy || isDeleted}
                                              onChange={(e) =>
                                                setSelectedEndDateByBranch((prev) => ({
                                                  ...prev,
                                                  [branch.id]: e.target.value,
                                                }))
                                              }
                                              className="h-8 rounded-lg border border-input bg-background pl-7 pr-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 disabled:cursor-not-allowed disabled:opacity-50"
                                            />
                                          </div>
                                          {selectedEndDate && !isDeleted && (
                                            <button
                                              type="button"
                                              disabled={isBusy}
                                              aria-label={`Clear expiry date for ${branch.name}`}
                                              title="Clear expiry date (active indefinitely)"
                                              data-testid={`clear-expiry-btn-${branch.id}`}
                                              onClick={() =>
                                                setSelectedEndDateByBranch((prev) => ({
                                                  ...prev,
                                                  [branch.id]: "",
                                                }))
                                              }
                                              className="inline-flex h-8 w-7 items-center justify-center rounded-lg border border-input bg-background text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
                                            >
                                              <X className="h-3.5 w-3.5" />
                                            </button>
                                          )}
                                        </div>

                                        <Button
                                          type="button"
                                          size="sm"
                                          variant="outline"
                                          disabled={isBusy || isDeleted || !selectedPlanCode}
                                          onClick={() => handleAssign(branch)}
                                          data-testid={`assign-plan-btn-${branch.id}`}
                                          className="h-8 px-3 text-xs shrink-0"
                                        >
                                          <CreditCard className="h-3.5 w-3.5 mr-1" />
                                          Assign
                                        </Button>
                                      </div>
                                      <p className="text-[11px] text-muted-foreground text-right">
                                        Plan Expiry Date (Optional): Leave blank for lifetime access. Set a date to auto-expire the plan.
                                      </p>
                                    </div>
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
    </div>
  );
}
