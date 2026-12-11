"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Plus,
  Building2,
  MapPin,
  CreditCard,
  ShieldCheck,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { createVendorAndBranchAction } from "../lifecycle-actions";
import {
  AUSTRALIAN_STATE_CODES,
  type AustralianStateCode,
  type InitialAdminStatus,
} from "@/lib/validation/admin-panel";
import type { PlanOption } from "./vendors-table";

interface CreateVendorBranchModalProps {
  plans: PlanOption[];
}

export function CreateVendorBranchModal({ plans }: CreateVendorBranchModalProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  // Section 1: Vendor Details
  const [vendorName, setVendorName] = useState("");
  const [billingEmail, setBillingEmail] = useState("");
  const [abn, setAbn] = useState("");
  const [phone, setPhone] = useState("");
  const [orgStatus, setOrgStatus] = useState<InitialAdminStatus>("approved");

  // Section 2: First Branch Details
  const [branchName, setBranchName] = useState("");
  const [branchCity, setBranchCity] = useState("");
  const [branchState, setBranchState] = useState<AustralianStateCode>("NSW");
  const [branchAddress, setBranchAddress] = useState("");
  const [branchStatus, setBranchStatus] = useState<InitialAdminStatus>("approved");

  // Section 3: Plan Assignment (dynamic from public.plans)
  const [planCode, setPlanCode] = useState<string>(plans[0]?.code ?? "");

  const resetForm = () => {
    setVendorName("");
    setBillingEmail("");
    setAbn("");
    setPhone("");
    setOrgStatus("approved");
    setBranchName("");
    setBranchCity("");
    setBranchState("NSW");
    setBranchAddress("");
    setBranchStatus("approved");
    setPlanCode(plans[0]?.code ?? "");
    setFormError(null);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen) {
      setFormError(null);
      if (!planCode && plans[0]?.code) {
        setPlanCode(plans[0].code);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFormError(null);

    if (!planCode) {
      setFormError("Please select a subscription plan.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await createVendorAndBranchAction(
        {
          name: vendorName,
          billingEmail,
          abn,
          phone,
          status: orgStatus,
        },
        {
          name: branchName,
          city: branchCity,
          state: branchState,
          address: branchAddress,
          phone,
          status: branchStatus,
        },
        planCode,
      );

      if (res.success) {
        toast.success(res.message);
        resetForm();
        setOpen(false);
        startTransition(() => router.refresh());
      } else {
        setFormError(res.message);
        toast.error(res.message);
      }
    } catch {
      const msg = "Unexpected error while creating vendor and branch.";
      setFormError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Button
        type="button"
        onClick={() => handleOpenChange(true)}
        data-testid="open-create-vendor-modal"
        className="bg-orange-600 hover:bg-orange-700 text-white shrink-0"
      >
        <Plus className="h-4 w-4 mr-1.5" />
        Create New Vendor
      </Button>

      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-foreground">
              Create New Vendor, First Branch &amp; Plan
            </DialogTitle>
            <DialogDescription className="text-sm text-muted-foreground">
              Onboard a vendor organization, create their first branch, and assign a manual/offline plan in one atomic transaction without Stripe checkout.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-5 pt-2">
            {formError && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
              >
                {formError}
              </div>
            )}

            {/* 1. Vendor Details */}
            <fieldset className="rounded-xl border border-border bg-muted/20 p-4 space-y-3">
              <legend className="px-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground inline-flex items-center gap-1.5">
                <Building2 className="h-3.5 w-3.5 text-primary" />
                1. Vendor Details
              </legend>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label
                    htmlFor="admin-create-vendor-name"
                    className="text-xs font-medium text-foreground"
                  >
                    Vendor / Business Name *
                  </label>
                  <input
                    id="admin-create-vendor-name"
                    type="text"
                    required
                    value={vendorName}
                    onChange={(e) => setVendorName(e.target.value)}
                    placeholder="e.g. Pacific Coast Car Rentals"
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="admin-create-vendor-email"
                    className="text-xs font-medium text-foreground"
                  >
                    Billing Email *
                  </label>
                  <input
                    id="admin-create-vendor-email"
                    type="email"
                    required
                    value={billingEmail}
                    onChange={(e) => setBillingEmail(e.target.value)}
                    placeholder="ops@pacificrentals.com.au"
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="admin-create-vendor-abn"
                    className="text-xs font-medium text-foreground"
                  >
                    ABN (11 Digits) *
                  </label>
                  <input
                    id="admin-create-vendor-abn"
                    type="text"
                    required
                    inputMode="numeric"
                    value={abn}
                    onChange={(e) => setAbn(e.target.value)}
                    placeholder="51 824 753 556"
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="admin-create-vendor-phone"
                    className="text-xs font-medium text-foreground"
                  >
                    Contact Phone (Optional)
                  </label>
                  <input
                    id="admin-create-vendor-phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+61 412 345 678"
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
                  />
                </div>
              </div>

              <div className="max-w-xs space-y-1">
                <label className="text-xs font-medium text-foreground block">
                  Initial Vendor Status
                </label>
                <Select
                  value={orgStatus}
                  onValueChange={(val) => {
                    if (val === "approved" || val === "pending") setOrgStatus(val);
                  }}
                >
                  <SelectTrigger aria-label="Initial vendor status" className="h-9 text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="approved">Approved (Active immediately)</SelectItem>
                    <SelectItem value="pending">Pending Review</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </fieldset>

            {/* 2. First Branch Details */}
            <fieldset className="rounded-xl border border-border bg-muted/20 p-4 space-y-3">
              <legend className="px-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground inline-flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5 text-primary" />
                2. First Branch Details
              </legend>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label
                    htmlFor="admin-create-branch-name"
                    className="text-xs font-medium text-foreground"
                  >
                    Branch Name *
                  </label>
                  <input
                    id="admin-create-branch-name"
                    type="text"
                    required
                    value={branchName}
                    onChange={(e) => setBranchName(e.target.value)}
                    placeholder="e.g. Sydney Airport Branch"
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="admin-create-branch-city"
                    className="text-xs font-medium text-foreground"
                  >
                    City / Location *
                  </label>
                  <input
                    id="admin-create-branch-city"
                    type="text"
                    required
                    value={branchCity}
                    onChange={(e) => setBranchCity(e.target.value)}
                    placeholder="e.g. Sydney"
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-foreground block">
                    State / Territory *
                  </label>
                  <Select
                    value={branchState}
                    onValueChange={(val) => {
                      if (
                        typeof val === "string" &&
                        (AUSTRALIAN_STATE_CODES as readonly string[]).includes(val)
                      ) {
                        setBranchState(val as AustralianStateCode);
                      }
                    }}
                  >
                    <SelectTrigger aria-label="Branch state" className="h-9 text-sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {AUSTRALIAN_STATE_CODES.map((st) => (
                        <SelectItem key={st} value={st}>
                          {st}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-foreground block">
                    Initial Branch Status
                  </label>
                  <Select
                    value={branchStatus}
                    onValueChange={(val) => {
                      if (val === "approved" || val === "pending") setBranchStatus(val);
                    }}
                  >
                    <SelectTrigger aria-label="Initial branch status" className="h-9 text-sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="approved">Approved (Publicly visible)</SelectItem>
                      <SelectItem value="pending">Pending (Hidden until approved)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="admin-create-branch-address"
                  className="text-xs font-medium text-foreground"
                >
                  Physical Street Address *
                </label>
                <input
                  id="admin-create-branch-address"
                  type="text"
                  required
                  value={branchAddress}
                  onChange={(e) => setBranchAddress(e.target.value)}
                  placeholder="e.g. 241 O'Riordan St, Mascot NSW 2020"
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
                />
              </div>
            </fieldset>

            {/* 3. Dynamic Plan Assignment (Manual / Offline) */}
            <fieldset className="rounded-xl border border-border bg-muted/20 p-4 space-y-3">
              <legend className="px-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground inline-flex items-center gap-1.5">
                <CreditCard className="h-3.5 w-3.5 text-primary" />
                3. Subscription Plan Assignment
              </legend>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex-1 space-y-1">
                  <label className="text-xs font-medium text-foreground block">
                    Select Plan (from public.plans) *
                  </label>
                  <Select
                    value={planCode}
                    onValueChange={(val) => {
                      if (typeof val === "string") setPlanCode(val);
                    }}
                    disabled={plans.length === 0}
                  >
                    <SelectTrigger
                      aria-label="Select subscription plan for new branch"
                      data-testid="create-vendor-plan-select"
                      className="h-9 text-sm"
                    >
                      <SelectValue placeholder="Choose a plan..." />
                    </SelectTrigger>
                    <SelectContent>
                      {plans.map((plan) => (
                        <SelectItem key={plan.code} value={plan.code}>
                          {plan.name}
                          {plan.vehicleLimit != null
                            ? ` (${plan.vehicleLimit} vehicles)`
                            : " (Unlimited vehicles)"}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="sm:pt-5">
                  <Badge
                    variant="outline"
                    data-testid="manual-offline-indicator"
                    className="bg-blue-50 text-blue-700 border-blue-200 px-2.5 py-1 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Manual / Offline Payment
                  </Badge>
                </div>
              </div>

              <p className="text-xs text-muted-foreground">
                Bypasses Stripe checkout. The assigned plan activates immediately on this branch and is recorded in <code className="text-[11px]">admin_action_logs</code>.
              </p>
            </fieldset>

            <DialogFooter className="gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                disabled={submitting}
                onClick={() => setOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={submitting || plans.length === 0}
                data-testid="submit-create-vendor-btn"
                className="bg-orange-600 hover:bg-orange-700 text-white"
              >
                {submitting && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}
                {submitting ? "Creating..." : "Create Vendor & Assign Plan"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
