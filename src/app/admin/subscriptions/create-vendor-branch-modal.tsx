"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, Building2, MapPin, CreditCard, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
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
} from "@/lib/validation/admin-panel";

export interface PlanOption {
  code: string;
  name: string;
  vehicleLimit: number | null;
}

interface CreateVendorBranchModalProps {
  plans: PlanOption[];
}

export function CreateVendorBranchModal({ plans }: CreateVendorBranchModalProps) {
  const router = useRouter();
  const submitInFlightRef = useRef(false);
  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  // 1. Vendor Details
  const [vendorName, setVendorName] = useState("");
  const [billingEmail, setBillingEmail] = useState("");
  const [abn, setAbn] = useState("");
  const [phone, setPhone] = useState("");

  // 2. First Branch Details
  const [branchName, setBranchName] = useState("");
  const [branchCity, setBranchCity] = useState("");
  const [branchState, setBranchState] = useState<AustralianStateCode>("NSW");
  const [branchAddress, setBranchAddress] = useState("");

  // 3. Dynamic Plan Assignment from public.plans
  const [planCode, setPlanCode] = useState<string>(plans[0]?.code ?? "");
  const [endDate, setEndDate] = useState<string>("");

  const resetForm = () => {
    setVendorName("");
    setBillingEmail("");
    setAbn("");
    setPhone("");
    setBranchName("");
    setBranchCity("");
    setBranchState("NSW");
    setBranchAddress("");
    setPlanCode(plans[0]?.code ?? "");
    setEndDate("");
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
    if (submitInFlightRef.current || submitting) {
      return;
    }
    setFormError(null);

    if (!planCode) {
      setFormError("Please select a subscription plan.");
      return;
    }

    submitInFlightRef.current = true;
    setSubmitting(true);
    try {
      const res = await createVendorAndBranchAction(
        {
          name: vendorName,
          billingEmail,
          abn,
          phone,
          status: "approved",
        },
        {
          name: branchName,
          city: branchCity,
          state: branchState,
          address: branchAddress,
          phone,
          status: "approved",
        },
        planCode,
        endDate.trim() || null,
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
      submitInFlightRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <>
      <Button
        type="button"
        onClick={() => handleOpenChange(true)}
        data-testid="open-create-vendor-branch-modal"
        className="bg-orange-600 hover:bg-orange-700 text-white shrink-0"
      >
        <Plus className="h-4 w-4 mr-1.5" />
        Create Vendor &amp; Branch
      </Button>

      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-foreground">
              Create Vendor, First Branch &amp; Assign Plan
            </DialogTitle>
            <DialogDescription className="text-sm text-muted-foreground">
              Create a new approved vendor organization, add their first approved branch, and assign an active subscription plan in a single transaction.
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
                    htmlFor="sub-create-vendor-name"
                    className="text-xs font-medium text-foreground"
                  >
                    Vendor / Business Name *
                  </label>
                  <input
                    id="sub-create-vendor-name"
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
                    htmlFor="sub-create-vendor-email"
                    className="text-xs font-medium text-foreground"
                  >
                    Billing Email *
                  </label>
                  <input
                    id="sub-create-vendor-email"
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
                    htmlFor="sub-create-vendor-abn"
                    className="text-xs font-medium text-foreground"
                  >
                    ABN (11 Digits) *
                  </label>
                  <input
                    id="sub-create-vendor-abn"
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
                    htmlFor="sub-create-vendor-phone"
                    className="text-xs font-medium text-foreground"
                  >
                    Contact Phone (Optional)
                  </label>
                  <input
                    id="sub-create-vendor-phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+61 412 345 678"
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
                  />
                </div>
              </div>
            </fieldset>

            {/* 2. First Branch Details */}
            <fieldset className="rounded-xl border border-border bg-muted/20 p-4 space-y-3">
              <legend className="px-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground inline-flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5 text-primary" />
                2. First Branch Details (Auto-Approved)
              </legend>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label
                    htmlFor="sub-create-branch-name"
                    className="text-xs font-medium text-foreground"
                  >
                    Branch Name *
                  </label>
                  <input
                    id="sub-create-branch-name"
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
                    htmlFor="sub-create-branch-city"
                    className="text-xs font-medium text-foreground"
                  >
                    City / Location *
                  </label>
                  <input
                    id="sub-create-branch-city"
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
                  <label
                    htmlFor="sub-create-branch-address"
                    className="text-xs font-medium text-foreground"
                  >
                    Physical Street Address *
                  </label>
                  <input
                    id="sub-create-branch-address"
                    type="text"
                    required
                    value={branchAddress}
                    onChange={(e) => setBranchAddress(e.target.value)}
                    placeholder="e.g. 241 O'Riordan St, Mascot NSW 2020"
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
                  />
                </div>
              </div>
            </fieldset>

            {/* 3. Dynamic Plan Selection */}
            <fieldset className="rounded-xl border border-border bg-muted/20 p-4 space-y-3">
              <legend className="px-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground inline-flex items-center gap-1.5">
                <CreditCard className="h-3.5 w-3.5 text-primary" />
                3. Subscription Plan
              </legend>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-foreground block">
                    Select Plan *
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

                <div className="space-y-1">
                  <label
                    htmlFor="sub-create-plan-expiry"
                    className="text-xs font-medium text-foreground block"
                  >
                    Plan Expiry Date (Optional)
                  </label>
                  <input
                    id="sub-create-plan-expiry"
                    type="date"
                    data-testid="create-vendor-plan-expiry-input"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full h-9 rounded-lg border border-border bg-background px-3 py-1.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Leave blank for lifetime access. Set a date to auto-expire the plan.
                  </p>
                </div>
              </div>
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
                data-testid="submit-create-vendor-branch-btn"
                className="bg-orange-600 hover:bg-orange-700 text-white"
              >
                {submitting && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}
                {submitting ? "Creating..." : "Create Vendor & Branch"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
