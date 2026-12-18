"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Search,
  Share2,
  CheckCircle2,
  Building2,
  AlertCircle,
  ArrowLeft,
  Send,
  Loader2,
  MapPin,
} from "lucide-react";
import { toast } from "sonner";
import { shareLeadAction } from "./actions";
import type {
  EligibleVendorOption,
  LeadShareHistoryRecord,
} from "@/lib/leads/lead-sharing";

export interface AdminAssignedVendorSummary {
  organizationId: string;
  vendorName: string;
  assignmentSource: string;
  status: string;
}

export interface AdminLeadSummary {
  id: string;
  customer_name: string;
  customer_email: string;
  customer_phone: string;
  phone_verified?: boolean;
  pickup_city: string;
  return_location?: string | null;
  start_date: string | null;
  end_date: string | null;
  message: string | null;
  status: string;
  vendor_id: string | null;
  vendor_name: string;
  vehicle_title: string;
  lead_source?: string | null;
  snapshot_price_per_day_aud?: number | null;
  snapshot_offer_price_aud?: number | null;
  assigned_vendors?: AdminAssignedVendorSummary[];
  created_at: string;
}

interface ShareLeadDialogProps {
  lead: AdminLeadSummary | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  eligibleVendors: EligibleVendorOption[];
  existingShares: LeadShareHistoryRecord[];
  onShared: (leadId: string, updatedHistory: LeadShareHistoryRecord[]) => void;
}

export function ShareLeadDialog({
  lead,
  open,
  onOpenChange,
  eligibleVendors,
  existingShares,
  onShared,
}: ShareLeadDialogProps) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const [step, setStep] = useState<"select" | "confirm">("select");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const alreadySharedOrgIds = useMemo(
    () =>
      new Set(
        existingShares
          .filter((s) => s.status !== "revoked")
          .map((s) => s.recipientOrganizationId),
      ),
    [existingShares],
  );

  const filteredVendors = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return eligibleVendors;
    return eligibleVendors.filter(
      (v) =>
        v.name.toLowerCase().includes(q) ||
        (v.abn ?? "").includes(q) ||
        (v.billingEmail?.toLowerCase().includes(q) ?? false) ||
        v.locations.some((l) => l.toLowerCase().includes(q)),
    );
  }, [eligibleVendors, search]);

  const selectedVendors = useMemo(
    () => eligibleVendors.filter((v) => selectedIds.includes(v.id)),
    [eligibleVendors, selectedIds],
  );

  const resetAndClose = (nextOpen: boolean) => {
    if (!nextOpen) {
      setSearch("");
      setSelectedIds([]);
      setNotes("");
      setStep("select");
      setError(null);
    }
    onOpenChange(nextOpen);
  };

  const toggleVendor = (orgId: string) => {
    setError(null);
    setSelectedIds((prev) =>
      prev.includes(orgId) ? prev.filter((id) => id !== orgId) : [...prev, orgId],
    );
  };

  if (!lead) return null;

  const shortLeadRef = lead.id.slice(0, 8).toUpperCase();

  const handleConfirmShare = () => {
    if (selectedIds.length === 0) {
      setError("Please select at least one vendor.");
      return;
    }

    setError(null);
    startTransition(async () => {
      const response = await shareLeadAction({
        leadId: lead.id,
        recipientOrganizationIds: selectedIds,
        notes: notes.trim() || undefined,
      });

      if (!response.success) {
        setError(response.error);
        return;
      }

      const sharedCount = response.result.shared.length;
      if (sharedCount > 0) {
        toast.success(
          `Lead #${shortLeadRef} shared with ${sharedCount} ${
            sharedCount === 1 ? "vendor" : "vendors"
          }.`,
        );
      } else if (response.result.skippedDuplicates.length > 0) {
        toast.info("Selected vendors have already received this lead.");
      }

      onShared(lead.id, response.history);
      router.refresh();
      resetAndClose(false);
    });
  };

  return (
    <Dialog open={open} onOpenChange={resetAndClose}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] flex flex-col p-0 overflow-hidden bg-white">
        <DialogHeader className="px-6 pt-6 pb-4 border-b border-slate-100 shrink-0">
          <DialogTitle className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <Share2 className="h-5 w-5 text-[#ea580c]" />
            {step === "select" ? "Share Lead with Vendors" : "Confirm Lead Sharing"}
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-500">
            Lead #{shortLeadRef} · Original vendor:{" "}
            <span className="font-semibold text-slate-700">{lead.vendor_name}</span>.
            The original lead owner and status will remain unchanged.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
          {/* Concise Lead Context Banner */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 text-xs space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-slate-900 text-sm">
                {lead.customer_name}
              </span>
              <Badge variant="outline" className="capitalize">
                Status: {lead.status}
              </Badge>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-slate-600">
              <span>
                Vehicle: <strong className="text-slate-800">{lead.vehicle_title}</strong>
              </span>
              {lead.pickup_city && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3 w-3 text-slate-400" />
                  {lead.pickup_city}
                </span>
              )}
              {lead.start_date && lead.end_date && (
                <span>
                  Dates: {lead.start_date} – {lead.end_date}
                </span>
              )}
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 flex items-center gap-2"
            >
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {step === "select" ? (
            <>
              {/* Vendor Search */}
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search active vendors by business name, ABN, email, or location..."
                  aria-label="Search eligible vendors"
                  className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#ea580c] focus:outline-none focus:ring-2 focus:ring-[#ea580c]/20"
                />
              </div>

              {/* Eligible Vendors List */}
              <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-64 overflow-y-auto">
                {filteredVendors.length === 0 ? (
                  <div className="p-6 text-center text-sm text-slate-500">
                    No matching eligible vendors found.
                  </div>
                ) : (
                  filteredVendors.map((vendor) => {
                    const isPrimary = Boolean(lead.vendor_id && vendor.id === lead.vendor_id);
                    const isAlreadyShared = alreadySharedOrgIds.has(vendor.id);
                    const isDisabled = isPrimary || isAlreadyShared;
                    const isSelected = selectedIds.includes(vendor.id);

                    return (
                      <label
                        key={vendor.id}
                        className={`flex items-start gap-3 px-4 py-3 transition-colors ${
                          isDisabled
                            ? "bg-slate-50/80 opacity-65 cursor-not-allowed"
                            : isSelected
                              ? "bg-orange-50/60 cursor-pointer"
                              : "hover:bg-slate-50 cursor-pointer"
                        }`}
                      >
                        <input
                          type="checkbox"
                          disabled={isDisabled}
                          checked={isSelected}
                          onChange={() => !isDisabled && toggleVendor(vendor.id)}
                          className="mt-1 h-4 w-4 rounded border-slate-300 accent-[#ea580c]"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-sm text-slate-900">
                              {vendor.name}
                            </span>
                            {isPrimary && (
                              <Badge variant="outline" className="text-[10px]">
                                Original Vendor
                              </Badge>
                            )}
                            {isAlreadyShared && (
                              <Badge variant="info" className="text-[10px]">
                                Already Shared
                              </Badge>
                            )}
                          </div>
                          <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-500">
                            {vendor.abn && <span>ABN {vendor.abn}</span>}
                            {vendor.billingEmail && <span>{vendor.billingEmail}</span>}
                            {vendor.locations.length > 0 && (
                              <span className="truncate">
                                {vendor.locations.slice(0, 3).join(" · ")}
                              </span>
                            )}
                          </div>
                        </div>
                      </label>
                    );
                  })
                )}
              </div>

              {/* Optional Admin Note */}
              <div className="space-y-1.5">
                <label
                  htmlFor="share-lead-notes"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Internal Admin Note (optional, audit log only)
                </label>
                <input
                  id="share-lead-notes"
                  type="text"
                  maxLength={500}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. Shared for backup availability in Western Sydney"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#ea580c] focus:outline-none focus:ring-2 focus:ring-[#ea580c]/20"
                />
              </div>
            </>
          ) : (
            /* Step 2: Explicit Confirmation View */
            <div className="space-y-4">
              <div className="rounded-xl border border-orange-200 bg-orange-50/60 p-4 space-y-2">
                <p className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-[#ea580c]" />
                  Selected Recipient Vendors ({selectedVendors.length})
                </p>
                <ul className="space-y-1.5">
                  {selectedVendors.map((v) => (
                    <li
                      key={v.id}
                      className="flex items-center justify-between rounded-lg bg-white border border-orange-100 px-3 py-2 text-xs"
                    >
                      <span className="font-semibold text-slate-900">{v.name}</span>
                      <span className="text-slate-500">
                        {v.billingEmail || v.phone || (v.abn ? `ABN ${v.abn}` : "No contact info")}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              {notes.trim() && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
                  <span className="font-semibold text-slate-800">Audit note: </span>
                  {notes.trim()}
                </div>
              )}

              <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5 text-xs text-emerald-900 flex items-start gap-2.5">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Non-destructive sharing</p>
                  <p className="mt-0.5 text-emerald-800">
                    The original lead remains assigned to <strong>{lead.vendor_name}</strong> with status{" "}
                    <strong>{lead.status}</strong>. Selected vendors will receive access to this enquiry in their Shared Leads dashboard and a vendor notification. No customer-facing email will be sent.
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="px-6 py-4 border-t border-slate-100 bg-slate-50/50 flex items-center justify-between gap-2 shrink-0">
          {step === "select" ? (
            <>
              <span className="text-xs font-medium text-slate-500">
                {selectedIds.length} vendor{selectedIds.length === 1 ? "" : "s"} selected
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => resetAndClose(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  disabled={selectedIds.length === 0}
                  onClick={() => setStep("confirm")}
                  className="bg-[#ea580c] hover:bg-[#d94e07] text-white"
                >
                  Review & Confirm
                </Button>
              </div>
            </>
          ) : (
            <>
              <Button
                type="button"
                variant="outline"
                disabled={isPending}
                onClick={() => setStep("select")}
                className="inline-flex items-center gap-1.5"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back
              </Button>
              <Button
                type="button"
                disabled={isPending}
                onClick={handleConfirmShare}
                className="bg-[#ea580c] hover:bg-[#d94e07] text-white inline-flex items-center gap-1.5"
              >
                {isPending ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Sharing...
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4" />
                    Confirm & Share Lead
                  </>
                )}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
