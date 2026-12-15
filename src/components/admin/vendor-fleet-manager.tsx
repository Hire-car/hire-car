"use client";

import { useDeferredValue, useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { VehicleImage } from "@/components/vehicle-image";
import {
  ArrowLeft,
  Building2,
  Car,
  CheckCircle2,
  CreditCard,
  Edit2,
  ExternalLink,
  Eye,
  GitBranch,
  MoreHorizontal,
  PauseCircle,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  XCircle,
} from "lucide-react";
import VehicleForm from "@/app/vendor/vehicles/vehicle-form";
import {
  softDeleteVehicleAction,
  updateVehicleStatusAction,
} from "@/app/admin/lifecycle-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { formatAustralianDate } from "@/lib/date-utils";
import { formatBranchDisplayLocation } from "@/lib/locations/format";
import type {
  AdminFleetVehicle,
  AdminVendorFleetData,
} from "@/lib/admin/vendor-fleet";
import type { VehicleLifecycleStatus } from "@/lib/validation/admin-panel";

interface AdminVendorFleetManagerProps {
  data: AdminVendorFleetData;
  basePath: string;
  createMode: boolean;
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
    default:
      return "bg-slate-100 text-slate-600 border-slate-200";
  }
}

export function AdminVendorFleetManager({
  data,
  basePath,
  createMode,
}: AdminVendorFleetManagerProps) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [busyVehicleId, setBusyVehicleId] = useState<string | null>(null);
  const [detailVehicle, setDetailVehicle] = useState<AdminFleetVehicle | null>(null);
  const [pendingDelete, setPendingDelete] = useState<AdminFleetVehicle | null>(null);
  const [isPending, startTransition] = useTransition();
  const pendingPostSaveRefreshRef = useRef(false);
  const postSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const {
    entryMode,
    vendor,
    lockedBranch,
    selectedBranchId,
    branches,
    limitInfo,
    canUseAi,
    counts,
    vehicles,
    totalCount,
    page,
    pageSize,
    editVehicle,
  } = data;

  const isFormOpen = createMode || Boolean(editVehicle);
  const hasBranches = branches.length > 0;

  useEffect(() => {
    if (!isFormOpen && pendingPostSaveRefreshRef.current) {
      pendingPostSaveRefreshRef.current = false;
      if (postSaveTimerRef.current) {
        clearTimeout(postSaveTimerRef.current);
        postSaveTimerRef.current = null;
      }
      startTransition(() => {
        router.refresh();
      });
    }
  }, [isFormOpen, router]);

  useEffect(() => {
    return () => {
      if (postSaveTimerRef.current) {
        clearTimeout(postSaveTimerRef.current);
      }
    };
  }, []);
  const isAtLimit =
    !limitInfo.hasActiveSubscription ||
    (limitInfo.hasLimit && limitInfo.currentCount >= (limitInfo.limit ?? 0));

  const buildScopedHref = (extra: Record<string, string | null | undefined>) => {
    const params = new URLSearchParams();
    if (entryMode === "vendor" && selectedBranchId) {
      params.set("branchId", selectedBranchId);
    }
    for (const [k, v] of Object.entries(extra)) {
      if (v === null || v === undefined || v === "") {
        params.delete(k);
      } else {
        params.set(k, v);
      }
    }
    const qs = params.toString();
    return qs ? `${basePath}?${qs}` : basePath;
  };

  const filteredVehicles = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    if (!q) return vehicles;
    return vehicles.filter((v) => {
      const branchText = formatBranchDisplayLocation(v.branches).toLowerCase();
      return (
        v.title.toLowerCase().includes(q) ||
        v.make.toLowerCase().includes(q) ||
        v.model.toLowerCase().includes(q) ||
        String(v.year).includes(q) ||
        v.category.toLowerCase().includes(q) ||
        branchText.includes(q) ||
        (v.vin ?? "").toLowerCase().includes(q) ||
        (v.license_plate ?? "").toLowerCase().includes(q)
      );
    });
  }, [vehicles, deferredSearch]);

  const handleStatusChange = async (
    vehicle: AdminFleetVehicle,
    newStatus: Exclude<VehicleLifecycleStatus, "deleted">,
  ) => {
    setBusyVehicleId(vehicle.id);
    try {
      const res = await updateVehicleStatusAction(vehicle.id, newStatus);
      if (res.success) {
        toast.success(res.message);
        startTransition(() => router.refresh());
      } else {
        toast.error(res.message);
      }
    } catch {
      toast.error("Failed to update vehicle publication status.");
    } finally {
      setBusyVehicleId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return;
    setBusyVehicleId(pendingDelete.id);
    try {
      const res = await softDeleteVehicleAction(pendingDelete.id);
      if (res.success) {
        toast.success(res.message);
        setPendingDelete(null);
        startTransition(() => router.refresh());
      } else {
        toast.error(res.message);
      }
    } catch {
      toast.error("Failed to delete vehicle.");
    } finally {
      setBusyVehicleId(null);
    }
  };

  const backHref = entryMode === "branch" ? "/admin/branches" : "/admin/vendors";
  const backLabel = entryMode === "branch" ? "Back to Branches" : "Back to Vendors";

  const formBranches = lockedBranch ? [lockedBranch] : branches;
  const formDefaultBranchId = lockedBranch?.id ?? selectedBranchId ?? undefined;
  const afterSaveHref = buildScopedHref({ action: null, edit: null });
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  const handleVehicleFormSuccess = ({
    branchId: savedBranchId,
  }: {
    vehicleId: string;
    branchId: string;
    isEdit: boolean;
  }) => {
    const destination =
      entryMode === "vendor" && selectedBranchId && savedBranchId && savedBranchId !== selectedBranchId
        ? basePath
        : afterSaveHref;
    pendingPostSaveRefreshRef.current = true;
    startTransition(() => {
      if (typeof router.replace === "function") {
        router.replace(destination, { scroll: false });
      } else {
        router.push(destination);
      }
    });
    if (postSaveTimerRef.current) {
      clearTimeout(postSaveTimerRef.current);
    }
    postSaveTimerRef.current = setTimeout(() => {
      if (pendingPostSaveRefreshRef.current) {
        pendingPostSaveRefreshRef.current = false;
        startTransition(() => {
          router.refresh();
        });
      }
    }, 120);
  };

  return (
    <div className="space-y-6">
      {/* Top Context & Vendor Header */}
      <section className="rounded-xl border border-border bg-card p-5 sm:p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={backHref}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
            >
              <ArrowLeft className="h-4 w-4" />
              {backLabel}
            </Link>
            {entryMode === "branch" && (
              <>
                <span className="text-muted-foreground">/</span>
                <Link
                  href={`/admin/vendors/${vendor.id}/listings`}
                  className="text-sm font-medium text-orange-600 hover:underline"
                >
                  All {vendor.name} Listings
                </Link>
              </>
            )}
          </div>

          {!isFormOpen && (
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isPending}
                onClick={() => startTransition(() => router.refresh())}
                className="rounded-xl gap-1.5"
                title="Refresh fleet list"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isPending ? "animate-spin" : ""}`} />
                Refresh
              </Button>
              {hasBranches ? (
                <Link href={buildScopedHref({ action: "new", edit: null })} prefetch={false}>
                  <Button className="bg-[#ea580c] hover:bg-[#d94e07] text-white rounded-xl gap-1.5">
                    <Plus className="h-4 w-4" />
                    Add Vehicle Listing
                  </Button>
                </Link>
              ) : (
                <Button disabled className="rounded-xl gap-1.5" title="Vendor has no branches">
                  <Plus className="h-4 w-4" />
                  Add Vehicle Listing
                </Button>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <Building2 className="h-5 w-5 text-orange-600 shrink-0" />
              <h1 className="text-xl sm:text-2xl font-semibold text-foreground">
                {entryMode === "branch" && lockedBranch
                  ? `${lockedBranch.name} — Branch Fleet`
                  : `${vendor.name} — Fleet Management`}
              </h1>
              <Badge
                variant="outline"
                className={`capitalize ${getStatusBadgeClass(vendor.status)}`}
              >
                Vendor: {vendor.status}
              </Badge>
              {lockedBranch && (
                <Badge
                  variant="outline"
                  className={`capitalize ${getStatusBadgeClass(lockedBranch.status)}`}
                >
                  Branch: {lockedBranch.status}
                </Badge>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm text-muted-foreground">
              <span>
                Vendor: <strong className="text-foreground">{vendor.name}</strong>
              </span>
              <span>
                ID: <code className="rounded bg-muted px-1.5 py-0.5 text-xs">{vendor.id}</code>
              </span>
              {vendor.abn && (
                <span>
                  ABN: <strong className="text-foreground">{vendor.abn}</strong>
                </span>
              )}
              {lockedBranch && (
                <span className="inline-flex items-center gap-1">
                  <GitBranch className="h-3.5 w-3.5 text-orange-600" />
                  <strong className="text-foreground">
                    {formatBranchDisplayLocation(lockedBranch) || lockedBranch.name}
                  </strong>
                </span>
              )}
            </div>
          </div>

          {/* Subscription & Vehicle Limit Summary */}
          <div className="rounded-xl border border-border bg-muted/40 px-4 py-3 text-sm shrink-0">
            <div className="flex items-center gap-2 font-medium text-foreground">
              <CreditCard className="h-4 w-4 text-orange-600" />
              <span>
                Plan:{" "}
                <strong className="uppercase">
                  {limitInfo.hasActiveSubscription && limitInfo.planCode
                    ? limitInfo.planCode
                    : "No Active Plan"}
                </strong>
              </span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Fleet usage:{" "}
              <strong className="text-foreground">
                {limitInfo.hasActiveSubscription
                  ? `${limitInfo.currentCount} / ${limitInfo.hasLimit ? limitInfo.limit : "Unlimited"}`
                  : `${limitInfo.currentCount} (Subscription required to publish)`}
              </strong>
            </p>
            {(!limitInfo.hasActiveSubscription || isAtLimit) && (
              <Link
                href="/admin/subscriptions"
                className="mt-1 inline-block text-xs font-semibold text-orange-600 hover:underline"
              >
                Manage plan in Subscriptions →
              </Link>
            )}
          </div>
        </div>
      </section>

      {/* Subscription / No-branch Guardrail Alerts */}
      {!hasBranches && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          This vendor has no active branches yet. Create or approve a branch for this vendor before adding vehicle listings.
        </div>
      )}

      {createMode && isAtLimit && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {!limitInfo.hasActiveSubscription
            ? "This vendor does not have an active subscription plan. Assign a Starter, Growth, or Pro plan in Subscriptions before creating a listing."
            : `This vendor has reached their ${limitInfo.planCode} plan limit (${limitInfo.currentCount}/${limitInfo.limit} vehicles). Upgrade their plan in Subscriptions to add more listings.`}
        </div>
      )}

      {/* Fleet Statistics (Actual DB Status Counts) */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {[
          { label: "Total Vehicles", count: counts.total, cls: "border-border bg-card text-foreground" },
          { label: "Approved", count: counts.approved, cls: "border-emerald-200 bg-emerald-50/70 text-emerald-800" },
          { label: "Pending", count: counts.pending, cls: "border-amber-200 bg-amber-50/70 text-amber-900" },
          { label: "Suspended", count: counts.suspended, cls: "border-red-200 bg-red-50/70 text-red-800" },
          { label: "Rejected", count: counts.rejected, cls: "border-rose-200 bg-rose-50/70 text-rose-800" },
        ].map((card) => (
          <div
            key={card.label}
            className={`rounded-xl border p-4 shadow-xs ${card.cls}`}
          >
            <p className="text-xs font-medium uppercase tracking-wider opacity-80">
              {card.label}
            </p>
            <p className="mt-1 text-2xl font-bold">{card.count}</p>
          </div>
        ))}
      </section>

      {/* Branch Selector (Vendor entry mode) */}
      {entryMode === "vendor" && (
        <section className="rounded-xl border border-border bg-card p-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <GitBranch className="h-4 w-4 text-orange-600" />
              <span>Filter by Branch</span>
            </div>
            {selectedBranchId && (
              <Link
                href={buildScopedHref({ branchId: null, page: null })}
                className="text-xs font-semibold text-orange-600 hover:underline"
              >
                Reset to All Branches
              </Link>
            )}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link
              href={buildScopedHref({ branchId: null, page: null })}
              prefetch={false}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                !selectedBranchId
                  ? "border-[#ea580c] bg-orange-50 text-[#c2410c]"
                  : "border-border bg-background text-muted-foreground hover:text-foreground"
              }`}
            >
              All Branches ({branches.length})
            </Link>
            {branches.map((branch) => {
              const active = selectedBranchId === branch.id;
              return (
                <Link
                  key={branch.id}
                  href={buildScopedHref({ branchId: branch.id, page: null })}
                  prefetch={false}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                    active
                      ? "border-[#ea580c] bg-orange-50 text-[#c2410c]"
                      : "border-border bg-background text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {formatBranchDisplayLocation(branch) || branch.name}
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {/* Reused Create / Edit Vehicle Form */}
      {isFormOpen && (
        <section className="rounded-2xl border border-border bg-card p-4 sm:p-6 shadow-sm">
          {!hasBranches ? (
            <div className="py-6 text-center space-y-3">
              <p className="text-sm font-medium text-foreground">
                Cannot add a vehicle because this vendor has no branches.
              </p>
              <Link href={afterSaveHref} prefetch={false}>
                <Button variant="outline">Back to Fleet List</Button>
              </Link>
            </div>
          ) : (
            <VehicleForm
              key={editVehicle ? `edit-${editVehicle.id}` : `create-${formDefaultBranchId || "vendor"}`}
              organizationId={vendor.id}
              branches={formBranches}
              isAtLimit={isAtLimit}
              canUseAi={canUseAi}
              defaultBranchId={formDefaultBranchId}
              lockBranchSelection={Boolean(lockedBranch)}
              cancelHref={afterSaveHref}
              afterSaveHref={afterSaveHref}
              onSuccess={handleVehicleFormSuccess}
              contextBanner={{
                vendorName: vendor.name,
                branchLabel: lockedBranch
                  ? formatBranchDisplayLocation(lockedBranch) || lockedBranch.name
                  : undefined,
              }}
              editVehicle={editVehicle}
              editImages={editVehicle?.vehicle_images ?? []}
            />
          )}
        </section>
      )}

      {/* Vehicle Fleet List */}
      <section className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative max-w-sm w-full">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title, make, model, VIN, plate, branch..."
              className="w-full rounded-lg border border-border bg-background pl-10 pr-4 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
            />
          </div>
          <p className="text-xs sm:text-sm text-muted-foreground">
            Showing <strong className="text-foreground">{filteredVehicles.length}</strong> of{" "}
            <strong className="text-foreground">{totalCount}</strong> vehicle
            {totalCount === 1 ? "" : "s"}
          </p>
        </div>

        {filteredVehicles.length === 0 ? (
          <div className="rounded-xl border border-border bg-card p-10 text-center space-y-3">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-muted">
              <Car className="h-6 w-6 text-muted-foreground" />
            </div>
            <p className="text-base font-semibold text-foreground">
              {deferredSearch.trim()
                ? "No vehicles match your search"
                : selectedBranchId
                  ? "No vehicles listed in this branch yet"
                  : "No vehicles listed for this vendor yet"}
            </p>
            <p className="text-sm text-muted-foreground">
              {deferredSearch.trim()
                ? "Try clearing your search query or switching branches."
                : hasBranches
                  ? "Use Add Vehicle Listing above to create a listing on behalf of this vendor."
                  : "Add an approved branch for this vendor first."}
            </p>
            {deferredSearch.trim() && (
              <Button variant="outline" size="sm" onClick={() => setSearch("")}>
                Clear search
              </Button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-sm">
            <table className="w-full min-w-[780px] text-left text-sm">
              <thead className="border-b border-border bg-muted/40 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Vehicle</th>
                  <th className="px-4 py-3">Branch</th>
                  <th className="px-4 py-3">Rate</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Updated</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredVehicles.map((vehicle) => {
                  const branchLabel =
                    formatBranchDisplayLocation(vehicle.branches) || "Unknown branch";
                  const busy = busyVehicleId === vehicle.id;

                  return (
                    <tr key={vehicle.id} className="hover:bg-muted/20 transition-colors">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <div className="relative h-12 w-16 shrink-0 overflow-hidden rounded-lg border border-border bg-white">
                            <VehicleImage
                              src={vehicle.thumbnailUrl}
                              alt={vehicle.title}
                              fill
                              unoptimized
                              sizes="64px"
                              className="object-contain object-center p-0.5"
                            />
                          </div>
                          <div className="min-w-0">
                            <p className="font-medium text-foreground truncate max-w-[230px]">
                              {vehicle.title}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {vehicle.make} {vehicle.model} · {vehicle.year} · {vehicle.category}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">{branchLabel}</td>
                      <td className="px-4 py-3">
                        <span className="font-semibold text-foreground">
                          ${vehicle.price_per_day_aud}
                        </span>
                        <span className="text-xs text-muted-foreground">/day</span>
                        {vehicle.offer_price_aud != null && (
                          <div className="text-xs text-emerald-700 font-medium">
                            Offer: ${vehicle.offer_price_aud}/day
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <Badge
                          variant="outline"
                          className={`capitalize ${getStatusBadgeClass(vehicle.status)}`}
                        >
                          {vehicle.status}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">
                        {formatAustralianDate(vehicle.updated_at || vehicle.created_at)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setDetailVehicle(vehicle)}
                            className="h-8 gap-1 px-2.5 text-xs"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            View
                          </Button>
                          <Link
                            href={buildScopedHref({ edit: vehicle.id, action: null })}
                            prefetch={false}
                          >
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-8 gap-1 px-2.5 text-xs"
                            >
                              <Edit2 className="h-3.5 w-3.5" />
                              Edit
                            </Button>
                          </Link>
                          <DropdownMenu>
                            <DropdownMenuTrigger
                              disabled={busy}
                              aria-label={`Manage publication status for ${vehicle.title}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-background text-foreground hover:bg-muted disabled:opacity-50"
                            >
                              <MoreHorizontal className="h-4 w-4" />
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-48">
                              <DropdownMenuItem
                                onClick={() => handleStatusChange(vehicle, "approved")}
                                className="gap-2 text-emerald-700"
                              >
                                <CheckCircle2 className="h-4 w-4" />
                                Approve Listing
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onClick={() => handleStatusChange(vehicle, "pending")}
                                className="gap-2 text-amber-700"
                              >
                                <PauseCircle className="h-4 w-4" />
                                Move to Pending
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onClick={() => handleStatusChange(vehicle, "suspended")}
                                className="gap-2 text-orange-700"
                              >
                                <PauseCircle className="h-4 w-4" />
                                Suspend Listing
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onClick={() => handleStatusChange(vehicle, "rejected")}
                                className="gap-2 text-red-700"
                              >
                                <XCircle className="h-4 w-4" />
                                Reject Listing
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                onClick={() => setPendingDelete(vehicle)}
                                className="gap-2 text-red-700 font-medium"
                              >
                                <Trash2 className="h-4 w-4" />
                                Delete Listing
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between py-2 text-sm text-muted-foreground">
            <span>
              Page {page} of {totalPages}
            </span>
            <div className="flex gap-2">
              {page > 1 && (
                <Link
                  href={buildScopedHref({ page: String(page - 1) })}
                  className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted"
                >
                  Previous
                </Link>
              )}
              {page < totalPages && (
                <Link
                  href={buildScopedHref({ page: String(page + 1) })}
                  className="rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted"
                >
                  Next
                </Link>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Complete Vehicle Information & Photographs Dialog */}
      <Dialog
        open={Boolean(detailVehicle)}
        onOpenChange={(open) => !open && setDetailVehicle(null)}
      >
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          {detailVehicle && (
            <>
              <DialogHeader>
                <div className="flex flex-wrap items-center gap-2 pr-6">
                  <DialogTitle>{detailVehicle.title}</DialogTitle>
                  <Badge
                    variant="outline"
                    className={`capitalize ${getStatusBadgeClass(detailVehicle.status)}`}
                  >
                    {detailVehicle.status}
                  </Badge>
                </div>
                <DialogDescription>
                  {detailVehicle.make} {detailVehicle.model} · {detailVehicle.year} ·{" "}
                  {detailVehicle.category} · Branch:{" "}
                  {formatBranchDisplayLocation(detailVehicle.branches) || "—"}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-5 text-sm">
                {/* Photographs */}
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
                    Photographs ({detailVehicle.vehicle_images.length})
                  </h3>
                  {detailVehicle.vehicle_images.length > 0 ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      {detailVehicle.vehicle_images.map((img) => (
                        <div
                          key={img.id}
                          className="relative aspect-[4/3] overflow-hidden rounded-lg border border-border bg-white"
                        >
                          {img.url ? (
                            <VehicleImage
                              src={img.url}
                              alt={img.alt_text || detailVehicle.title}
                              fill
                              unoptimized
                              sizes="(max-width: 640px) 50vw, 220px"
                              className="object-contain object-center p-1"
                            />
                          ) : (
                            <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                              Unavailable
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground italic">
                      No photographs uploaded yet.
                    </p>
                  )}
                </div>

                {/* Specs & Registration */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 rounded-xl border border-border bg-muted/30 p-4">
                  <div>
                    <span className="text-xs text-muted-foreground">Transmission</span>
                    <p className="font-medium text-foreground">{detailVehicle.transmission}</p>
                  </div>
                  <div>
                    <span className="text-xs text-muted-foreground">Fuel</span>
                    <p className="font-medium text-foreground">{detailVehicle.fuel}</p>
                  </div>
                  <div>
                    <span className="text-xs text-muted-foreground">Seats</span>
                    <p className="font-medium text-foreground">{detailVehicle.seats}</p>
                  </div>
                  <div>
                    <span className="text-xs text-muted-foreground">Color</span>
                    <p className="font-medium text-foreground">{detailVehicle.color || "—"}</p>
                  </div>
                  <div>
                    <span className="text-xs text-muted-foreground">License Plate</span>
                    <p className="font-medium text-foreground">
                      {detailVehicle.license_plate || "—"}
                    </p>
                  </div>
                  <div>
                    <span className="text-xs text-muted-foreground">VIN</span>
                    <p className="font-medium text-foreground break-all">
                      {detailVehicle.vin || "—"}
                    </p>
                  </div>
                </div>

                {/* Pricing & Rules */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-xl border border-border p-4">
                  <div>
                    <span className="text-xs text-muted-foreground">Daily Rate</span>
                    <p className="font-semibold text-foreground">
                      ${detailVehicle.price_per_day_aud} AUD
                    </p>
                  </div>
                  <div>
                    <span className="text-xs text-muted-foreground">Offer Rate</span>
                    <p className="font-semibold text-foreground">
                      {detailVehicle.offer_price_aud != null
                        ? `$${detailVehicle.offer_price_aud} AUD`
                        : "—"}
                    </p>
                  </div>
                  <div>
                    <span className="text-xs text-muted-foreground">Hourly Rate</span>
                    <p className="font-semibold text-foreground">
                      {detailVehicle.hourly_rate_aud != null
                        ? `$${detailVehicle.hourly_rate_aud} AUD`
                        : "—"}
                    </p>
                  </div>
                  <div>
                    <span className="text-xs text-muted-foreground">Weekend Rate</span>
                    <p className="font-semibold text-foreground">
                      {detailVehicle.weekend_rate_aud != null
                        ? `$${detailVehicle.weekend_rate_aud} AUD`
                        : "—"}
                    </p>
                  </div>
                  <div>
                    <span className="text-xs text-muted-foreground">Weekly Rate</span>
                    <p className="font-semibold text-foreground">
                      {detailVehicle.weekly_rate_aud != null
                        ? `$${detailVehicle.weekly_rate_aud} AUD`
                        : "Not provided"}
                    </p>
                  </div>
                  <div>
                    <span className="text-xs text-muted-foreground">Monthly Rate</span>
                    <p className="font-semibold text-foreground">
                      {detailVehicle.monthly_rate_aud != null
                        ? `$${detailVehicle.monthly_rate_aud} AUD`
                        : "—"}
                    </p>
                  </div>
                  <div>
                    <span className="text-xs text-muted-foreground">Distance Limit</span>
                    <p className="font-semibold text-foreground">
                      {detailVehicle.daily_distance_limit_km != null
                        ? `${detailVehicle.daily_distance_limit_km} km/day`
                        : "Unlimited"}
                    </p>
                  </div>
                  <div>
                    <span className="text-xs text-muted-foreground">Extra Distance Fee</span>
                    <p className="font-semibold text-foreground">
                      {detailVehicle.extra_distance_fee_aud != null
                        ? `$${detailVehicle.extra_distance_fee_aud} AUD/km`
                        : "—"}
                    </p>
                  </div>
                </div>

                {/* Fees & Policies and Record Timestamps */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-border bg-muted/20 p-4">
                  <div>
                    <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Booking Policies
                    </span>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <Badge variant="outline" className="text-xs">
                        Free Delivery: {detailVehicle.free_delivery ? "Yes" : "No"}
                      </Badge>
                      <Badge variant="outline" className="text-xs">
                        Free Cancellation: {detailVehicle.free_cancellation ? "Yes" : "No"}
                      </Badge>
                      <Badge variant="outline" className="text-xs">
                        No Hidden Fees: {detailVehicle.no_hidden_fees ? "Yes" : "No"}
                      </Badge>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <span className="text-xs text-muted-foreground">Created At</span>
                      <p className="font-medium text-foreground">
                        {formatAustralianDate(detailVehicle.created_at, "—")}
                      </p>
                    </div>
                    <div>
                      <span className="text-xs text-muted-foreground">Updated At</span>
                      <p className="font-medium text-foreground">
                        {formatAustralianDate(detailVehicle.updated_at, "—")}
                      </p>
                    </div>
                  </div>
                </div>

                {detailVehicle.features.length > 0 && (
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
                      Features
                    </h3>
                    <div className="flex flex-wrap gap-1.5">
                      {detailVehicle.features.map((feat) => (
                        <Badge key={feat} variant="outline" className="text-xs">
                          {feat}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}

                {detailVehicle.notes && (
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1">
                      Notes / Description
                    </h3>
                    <p className="whitespace-pre-line text-sm text-foreground">
                      {detailVehicle.notes}
                    </p>
                  </div>
                )}
              </div>

              <DialogFooter className="gap-2 sm:justify-between">
                <Link
                  href={`/cars/${detailVehicle.slug}`}
                  target="_blank"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-orange-600 hover:underline"
                >
                  Open Public Listing <ExternalLink className="h-3.5 w-3.5" />
                </Link>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setDetailVehicle(null)}
                  >
                    Close
                  </Button>
                  <Link
                    href={buildScopedHref({ edit: detailVehicle.id, action: null })}
                    onClick={() => setDetailVehicle(null)}
                  >
                    <Button className="bg-slate-900 text-white hover:bg-slate-800 gap-1.5">
                      <Edit2 className="h-3.5 w-3.5" />
                      Edit Vehicle
                    </Button>
                  </Link>
                </div>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Soft-Delete Confirmation Dialog */}
      <Dialog
        open={Boolean(pendingDelete)}
        onOpenChange={(open) => !open && setPendingDelete(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Soft Delete Vehicle Listing?</DialogTitle>
            <DialogDescription>
              This hides <strong>{pendingDelete?.title}</strong> from public search and fleet lists while preserving historical leads and booking records.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setPendingDelete(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={busyVehicleId === pendingDelete?.id}
              onClick={handleConfirmDelete}
            >
              Confirm Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
