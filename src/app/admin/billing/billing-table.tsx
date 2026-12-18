"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import { DataTable, type DataTableColumn } from "@/components/data-table";
import { Badge } from "@/components/ui/badge";
import { Search } from "lucide-react";
import type { BillingSourceKind, CanonicalVendorStatus } from "@/lib/admin/vendor-identity";

export interface BillingRow {
  id: string;
  vendor_id?: string;
  plan_code: string;
  status: string;
  listings_visible?: boolean;
  vendor_name: string;
  vendor_status?: CanonicalVendorStatus;
  billing_source?: BillingSourceKind;
  billing_source_label?: string;
  stripe_subscription_id?: string | null;
  period_start: string;
  period_end: string;
  created_at: string;
}

interface AdminBillingTableProps {
  data: BillingRow[];
}

const statusBadgeVariant = (status: string) => {
  switch (status) {
    case "active":
      return "success" as const;
    case "past_due":
      return "warning" as const;
    case "canceled":
    case "expired":
    case "unpaid":
      return "destructive" as const;
    case "trialing":
      return "info" as const;
    default:
      return "outline" as const;
  }
};

const vendorStatusChipStyle = (status: CanonicalVendorStatus) => {
  switch (status) {
    case "pending":
      return "bg-amber-50 text-amber-700 border-amber-200";
    case "suspended":
    case "rejected":
      return "bg-red-50 text-red-700 border-red-200";
    default:
      return "bg-slate-100 text-slate-600 border-slate-200";
  }
};

const billingSourceBadgeStyle = (kind: BillingSourceKind) => {
  switch (kind) {
    case "stripe_verified":
      return "bg-emerald-50 text-emerald-700 border-emerald-200";
    case "manual_offline":
      return "bg-slate-100 text-slate-700 border-slate-200";
    case "unlinked_local":
      return "bg-amber-50 text-amber-800 border-amber-300";
  }
};

function formatPeriodDate(value: string | null | undefined): string {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "—";
  return parsed.toLocaleDateString("en-AU");
}

export function AdminBillingTable({ data }: AdminBillingTableProps) {
  const [search, setSearch] = useState("");

  const filteredData = useMemo(() => {
    if (!search.trim()) return data;
    const q = search.toLowerCase();
    return data.filter(
      (s) =>
        s.vendor_name.toLowerCase().includes(q) ||
        s.plan_code.toLowerCase().includes(q) ||
        s.status.toLowerCase().includes(q) ||
        (s.vendor_status ?? "").toLowerCase().includes(q) ||
        (s.billing_source_label ?? "").toLowerCase().includes(q),
    );
  }, [data, search]);

  const columns: DataTableColumn<Record<string, unknown>>[] = [
    {
      key: "vendor_name",
      label: "Vendor",
      sortable: true,
      render: (val, row) => {
        const vendorName = val as string;
        const vendorStatus = row.vendor_status as CanonicalVendorStatus | undefined;
        const showNonApprovedChip =
          vendorStatus && vendorStatus !== "approved" && vendorStatus !== "unknown";

        return (
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-foreground">{vendorName}</span>
            {showNonApprovedChip && (
              <Link
                href={`/admin/vendors?status=${vendorStatus}`}
                data-testid="billing-vendor-status-chip"
                title={`Vendor organization is currently ${vendorStatus} in Vendor Moderation`}
                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold capitalize transition-opacity hover:opacity-80 ${vendorStatusChipStyle(vendorStatus)}`}
              >
                {vendorStatus}
              </Link>
            )}
          </div>
        );
      },
    },
    {
      key: "plan_code",
      label: "Plan",
      sortable: true,
      render: (val) => (
        <Badge variant="outline" className="capitalize">
          {val as string}
        </Badge>
      ),
    },
    {
      key: "status",
      label: "Status",
      sortable: true,
      render: (val, row) => {
        const status = val as string;
        const billingSource = row.billing_source as BillingSourceKind | undefined;
        const billingSourceLabel = row.billing_source_label as string | undefined;

        return (
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant={statusBadgeVariant(status)}>{status}</Badge>
            {billingSource && billingSourceLabel && (
              <span
                data-testid="billing-source-chip"
                data-billing-source={billingSource}
                title={
                  billingSource === "stripe_verified"
                    ? "Verified Stripe subscription"
                    : billingSource === "manual_offline"
                      ? "Manually assigned by admin without Stripe checkout"
                      : "Active local database record with no linked Stripe subscription ID"
                }
                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${billingSourceBadgeStyle(billingSource)}`}
              >
                {billingSourceLabel}
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: "listings_visible",
      label: "Listings",
      sortable: true,
      render: (val) => {
        const isVisible = val === true;
        return (
          <span
            data-testid="billing-listings-status"
            data-listings-visible={isVisible ? "true" : "false"}
            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap ${
              isVisible
                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                : "bg-red-50 text-red-700 border-red-200"
            }`}
          >
            {isVisible ? "Listings Active" : "Listings Hidden"}
          </span>
        );
      },
    },
    {
      key: "period_start",
      label: "Period Start",
      sortable: true,
      render: (val) => (
        <span className="text-sm text-muted-foreground">
          {formatPeriodDate(val as string)}
        </span>
      ),
    },
    {
      key: "period_end",
      label: "Period End",
      sortable: true,
      render: (val) => (
        <span className="text-sm text-muted-foreground">
          {formatPeriodDate(val as string)}
        </span>
      ),
    },
    {
      key: "created_at",
      label: "Created",
      sortable: true,
      render: (val) => (
        <span className="text-sm text-muted-foreground">
          {formatPeriodDate(val as string)}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      {/* Filter control */}
      <div className="relative max-w-sm">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <input
          type="text"
          placeholder="Search by vendor, plan, or status..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full rounded-lg border border-border bg-background pl-10 pr-4 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
        />
      </div>

      {filteredData.length === 0 ? (
        <div className="rounded-xl border border-border bg-card p-8 text-center">
          <p className="text-muted-foreground">No subscriptions found.</p>
        </div>
      ) : (
        <DataTable
          columns={columns}
          data={filteredData as unknown as Record<string, unknown>[]}
          pageSize={20}
          pageSizeOptions={[10, 20, 50]}
        />
      )}
    </div>
  );
}
