"use client";

import { useState, useMemo, useTransition } from "react";
import Link from "next/link";
import { VehicleImage } from "@/components/vehicle-image";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Search,
  MoreHorizontal,
  CheckCircle2,
  PauseCircle,
  XCircle,
  Trash2,
  ExternalLink,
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
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { formatAustralianDate } from "@/lib/date-utils";
import {
  approveSuspendedVehiclesAction,
  updateVehicleStatusAction,
  softDeleteVehicleAction,
} from "../lifecycle-actions";
import type { VehicleLifecycleStatus } from "@/lib/validation/admin-panel";

export interface ListingRow {
  id: string;
  slug: string;
  title: string;
  category: string;
  fuel: string;
  transmission: string;
  seats: number;
  price_per_day_aud: number;
  status: string;
  image_url: string;
  vendor_name: string;
  vendor_slug: string;
  vendor_status: string;
  branch_name: string;
  branch_city: string;
  branch_state: string;
  created_at: string;
  suspended_at: string | null;
}

interface AdminListingsTableProps {
  data: ListingRow[];
  statusFilter: string;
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
      return "bg-slate-100 text-slate-600 border-slate-200";
    default:
      return "bg-slate-100 text-slate-600 border-slate-200";
  }
}

export function AdminListingsTable({ data, statusFilter }: AdminListingsTableProps) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [busyVehicleId, setBusyVehicleId] = useState<string | null>(null);
  const [isBatchApproving, setIsBatchApproving] = useState(false);
  const [confirmBatchApprove, setConfirmBatchApprove] = useState(false);
  const [, startTransition] = useTransition();
  const [pendingDelete, setPendingDelete] = useState<ListingRow | null>(null);

  const filteredData = useMemo(() => {
    if (!search.trim()) return data;
    const q = search.toLowerCase();
    return data.filter(
      (v) =>
        v.title.toLowerCase().includes(q) ||
        v.vendor_name.toLowerCase().includes(q) ||
        v.branch_name.toLowerCase().includes(q) ||
        v.category.toLowerCase().includes(q) ||
        v.branch_city.toLowerCase().includes(q),
    );
  }, [data, search]);

  const handleStatusChange = async (
    vehicle: ListingRow,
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
      toast.error("Failed to update vehicle status.");
    } finally {
      setBusyVehicleId(null);
    }
  };

  const handleConfirmSoftDelete = async () => {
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

  const suspendedVisibleRows = useMemo(
    () => filteredData.filter((row) => row.status === "suspended"),
    [filteredData],
  );

  const handleConfirmBatchApprove = async () => {
    if (suspendedVisibleRows.length === 0) return;
    setIsBatchApproving(true);
    try {
      const res = await approveSuspendedVehiclesAction(suspendedVisibleRows.map((row) => row.id));
      if (res.success) {
        toast.success(res.message);
        setConfirmBatchApprove(false);
        startTransition(() => router.refresh());
      } else {
        toast.error(res.message);
      }
    } catch {
      toast.error("Failed to approve suspended listings.");
    } finally {
      setIsBatchApproving(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Search Filter & Batch Suspended Approval */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="relative max-w-sm flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <input
            type="search"
            aria-label="Search vehicle listings"
            placeholder="Search by vehicle, vendor, branch, or city..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-lg border border-border bg-background pl-10 pr-4 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
          />
        </div>

        {statusFilter === "suspended" && suspendedVisibleRows.length > 0 && (
          <Button
            type="button"
            variant="default"
            disabled={isBatchApproving}
            onClick={() => setConfirmBatchApprove(true)}
            className="shrink-0"
          >
            <CheckCircle2 className="h-4 w-4 mr-1.5" />
            Approve Filtered Suspended ({suspendedVisibleRows.length})
          </Button>
        )}
      </div>

      {filteredData.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-12 text-center shadow-xs">
          <p className="text-muted-foreground font-medium">
            No {statusFilter === "all" ? "" : `${statusFilter} `}listings found.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-border bg-card shadow-xs">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/40 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <th className="px-4 py-3">Image</th>
                <th className="px-4 py-3">Vehicle Name</th>
                <th className="px-4 py-3">Vendor / Branch</th>
                <th className="px-4 py-3">Current Status</th>
                <th className="px-4 py-3">Date Added</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {filteredData.map((row) => {
                const isBusy = busyVehicleId === row.id;
                return (
                  <tr
                    key={row.id}
                    data-testid={`vehicle-row-${row.id}`}
                    className="hover:bg-muted/20 transition-colors"
                  >
                    <td className="px-4 py-3">
                      <div className="relative h-14 w-24 rounded-lg border border-border bg-white overflow-hidden flex items-center justify-center">
                        <VehicleImage
                          src={row.image_url}
                          alt={row.title}
                          fill
                          unoptimized
                          sizes="96px"
                          className="object-contain object-center p-1"
                        />
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-foreground">{row.title}</div>
                      <div className="text-xs text-muted-foreground mt-0.5">
                        ${row.price_per_day_aud}/day · {row.category} · {row.fuel} · {row.transmission}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <Link
                        href={`/vendors/${row.vendor_slug}`}
                        className="font-medium text-primary hover:underline block"
                      >
                        {row.vendor_name}
                      </Link>
                      <div className="text-xs text-muted-foreground mt-0.5">
                        {row.branch_name} ({row.branch_city}, {row.branch_state})
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        variant="outline"
                        data-testid={`vehicle-status-badge-${row.id}`}
                        className={`capitalize text-xs font-semibold ${getStatusBadgeClass(row.status)}`}
                      >
                        {row.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">
                      {formatAustralianDate(row.created_at)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {row.status === "approved" && (
                          <Link
                            href={`/cars/${row.slug}`}
                            target="_blank"
                            aria-label={`View ${row.title} on marketplace`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </Link>
                        )}
                        <DropdownMenu>
                          <DropdownMenuTrigger
                            disabled={isBusy}
                            aria-label={`Vehicle actions for ${row.title}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground transition-colors disabled:opacity-50"
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem
                              onClick={() => handleStatusChange(row, "approved")}
                            >
                              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                              Approve
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => handleStatusChange(row, "suspended")}
                            >
                              <PauseCircle className="h-4 w-4 text-amber-600" />
                              Suspend
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => handleStatusChange(row, "rejected")}
                            >
                              <XCircle className="h-4 w-4 text-red-600" />
                              Reject
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              variant="destructive"
                              onClick={() => setPendingDelete(row)}
                            >
                              <Trash2 className="h-4 w-4" />
                              Delete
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

      {/* Batch Approve Suspended Confirmation Dialog */}
      <Dialog
        open={confirmBatchApprove}
        onOpenChange={(open) => {
          if (!open) setConfirmBatchApprove(false);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Approve Suspended Vehicle Listings</DialogTitle>
            <DialogDescription>
              This activates <strong>{suspendedVisibleRows.length}</strong> currently visible suspended listing(s), promotes approved images to public storage, indexes them into search, and records admin audit logs.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmBatchApprove(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={isBatchApproving}
              onClick={handleConfirmBatchApprove}
            >
              Confirm Approve ({suspendedVisibleRows.length})
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Soft-Delete Confirmation Dialog */}
      <Dialog
        open={Boolean(pendingDelete)}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete Vehicle Listing</DialogTitle>
            <DialogDescription>
              This performs a soft delete on <strong>{pendingDelete?.title}</strong>. It will be immediately hidden from public search while preserving all historical bookings and customer leads.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:justify-end">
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
              onClick={handleConfirmSoftDelete}
            >
              Confirm Soft Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
