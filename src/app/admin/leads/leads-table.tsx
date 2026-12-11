"use client";

import { useState, useMemo } from "react";
import { DataTable, type DataTableColumn } from "@/components/data-table";
import { Badge } from "@/components/ui/badge";
import { Search, Share2, History, Eye } from "lucide-react";
import { formatAustralianDate, formatAustralianTime } from "@/lib/date-utils";
import { ShareLeadDialog, type AdminLeadSummary } from "./share-lead-dialog";
import { LeadSharingHistoryDialog } from "./lead-sharing-history-dialog";
import { LeadDetailDialog } from "./lead-detail-dialog";
import type {
  EligibleVendorOption,
  LeadShareHistoryRecord,
} from "@/lib/leads/lead-sharing";

interface LeadRow extends AdminLeadSummary {
  lead_type: string;
}

interface AdminLeadsTableProps {
  data: LeadRow[];
  eligibleVendors?: EligibleVendorOption[];
  initialSharesByLeadId?: Record<string, LeadShareHistoryRecord[]>;
}

const statusBadgeVariant = (status: string) => {
  switch (status) {
    case "delivered":
      return "success" as const;
    case "new":
      return "info" as const;
    case "failed":
      return "destructive" as const;
    default:
      return "outline" as const;
  }
};

export function AdminLeadsTable({
  data,
  eligibleVendors = [],
  initialSharesByLeadId = {},
}: AdminLeadsTableProps) {
  const [search, setSearch] = useState("");
  const [sharesByLeadId, setSharesByLeadId] =
    useState<Record<string, LeadShareHistoryRecord[]>>(initialSharesByLeadId);
  const [shareTarget, setShareTarget] = useState<LeadRow | null>(null);
  const [historyTarget, setHistoryTarget] = useState<LeadRow | null>(null);
  const [detailTarget, setDetailTarget] = useState<LeadRow | null>(null);

  const filteredData = useMemo(() => {
    if (!search.trim()) return data;
    const q = search.toLowerCase();
    return data.filter(
      (l) =>
        l.customer_name.toLowerCase().includes(q) ||
        l.customer_email.toLowerCase().includes(q) ||
        l.customer_phone.toLowerCase().includes(q) ||
        l.pickup_city.toLowerCase().includes(q) ||
        (l.message ?? "").toLowerCase().includes(q) ||
        l.vendor_name.toLowerCase().includes(q) ||
        l.vehicle_title.toLowerCase().includes(q) ||
        l.lead_type.toLowerCase().includes(q),
    );
  }, [data, search]);

  const handleLeadShared = (
    leadId: string,
    updatedHistory: LeadShareHistoryRecord[],
  ) => {
    setSharesByLeadId((prev) => ({
      ...prev,
      [leadId]: updatedHistory,
    }));
  };

  const columns: DataTableColumn<Record<string, unknown>>[] = [
    {
      key: "customer_name",
      label: "Customer",
      sortable: true,
      render: (val, row) => (
        <button
          type="button"
          onClick={() => setDetailTarget(row as unknown as LeadRow)}
          className="font-medium text-foreground hover:text-primary hover:underline text-left"
        >
          {val as string}
        </button>
      ),
    },
    {
      key: "customer_email",
      label: "Email",
      sortable: true,
      render: (val) => {
        const email = (val as string)?.trim();
        return email ? (
          <a href={`mailto:${email}`} className="text-sm text-primary hover:underline">
            {email}
          </a>
        ) : (
          <span className="text-sm text-muted-foreground italic">Not provided</span>
        );
      },
    },
    {
      key: "customer_phone",
      label: "Phone",
      sortable: true,
      render: (val) => {
        const phone = (val as string)?.trim();
        return phone ? (
          <a href={`tel:${phone}`} className="text-sm text-foreground hover:underline">
            {phone}
          </a>
        ) : (
          <span className="text-sm text-muted-foreground italic">Not provided</span>
        );
      },
    },
    {
      key: "lead_type",
      label: "Type",
      sortable: true,
      render: (val) => (
        <Badge variant="outline" className="capitalize">
          {val as string}
        </Badge>
      ),
    },
    {
      key: "vendor_name",
      label: "Vendor",
      sortable: true,
      render: (val, row) => {
        const leadId = row.id as string;
        const shareCount = (sharesByLeadId[leadId] ?? []).filter(
          (s) => s.status !== "revoked",
        ).length;
        return (
          <div className="flex flex-col gap-1">
            <span>{val as string}</span>
            {shareCount > 0 && (
              <button
                type="button"
                onClick={() => setHistoryTarget(row as unknown as LeadRow)}
                className="w-fit inline-flex items-center gap-1 rounded-full bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 transition-colors"
              >
                <History className="h-3 w-3" />
                Shared ({shareCount})
              </button>
            )}
          </div>
        );
      },
    },
    {
      key: "vehicle_title",
      label: "Vehicle",
      sortable: true,
    },
    {
      key: "pickup_city",
      label: "Pickup & Dates",
      sortable: true,
      render: (val, row) => {
        const pickup = (val as string)?.trim();
        const start = row.start_date as string | null;
        const end = row.end_date as string | null;
        return (
          <div className="text-xs space-y-0.5 min-w-[130px]">
            <p className="font-medium text-foreground truncate">
              {pickup || <span className="text-muted-foreground italic">Not specified</span>}
            </p>
            {(start || end) && (
              <p className="text-muted-foreground whitespace-nowrap">
                {start ? formatAustralianDate(start) : "?"} → {end ? formatAustralianDate(end) : "?"}
              </p>
            )}
          </div>
        );
      },
    },
    {
      key: "status",
      label: "Status",
      sortable: true,
      render: (val) => (
        <Badge variant={statusBadgeVariant(val as string)}>{val as string}</Badge>
      ),
    },
    {
      key: "created_at",
      label: "Date",
      sortable: true,
      render: (val) => (
        <span className="text-sm text-muted-foreground">
          {formatAustralianDate(val as string)}
        </span>
      ),
    },
    {
      key: "created_at_time",
      label: "Time",
      sortable: false,
      render: (_val, row) => (
        <span className="text-sm text-muted-foreground">
          {formatAustralianTime(row.created_at as string)}
        </span>
      ),
    },
    {
      key: "actions",
      label: "Actions",
      sortable: false,
      render: (_val, row) => {
        const leadRow = row as unknown as LeadRow;
        return (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setDetailTarget(leadRow)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition-colors whitespace-nowrap"
              title="View full lead details"
            >
              <Eye className="h-3.5 w-3.5" />
              Details
            </button>
            <button
              type="button"
              onClick={() => setShareTarget(leadRow)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#ea580c] hover:bg-[#d94e07] px-2.5 py-1.5 text-xs font-semibold text-white shadow-xs transition-colors whitespace-nowrap"
            >
              <Share2 className="h-3.5 w-3.5" />
              Share Lead
            </button>
            <button
              type="button"
              onClick={() => setHistoryTarget(leadRow)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition-colors whitespace-nowrap"
              title="View lead sharing history"
            >
              <History className="h-3.5 w-3.5" />
              History
            </button>
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-4">
      {/* Filter control */}
      <div className="relative max-w-sm">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <input
          type="text"
          placeholder="Search by customer, pickup city, vendor, vehicle, or type..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full rounded-lg border border-border bg-background pl-10 pr-4 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
        />
      </div>

      {filteredData.length === 0 ? (
        <div className="rounded-xl border border-border bg-card p-8 text-center">
          <p className="text-muted-foreground">No leads found.</p>
        </div>
      ) : (
        <DataTable
          columns={columns}
          data={filteredData as unknown as Record<string, unknown>[]}
          pageSize={20}
          pageSizeOptions={[10, 20, 50]}
        />
      )}

      {/* Share Lead Dialog */}
      <ShareLeadDialog
        lead={shareTarget}
        open={Boolean(shareTarget)}
        onOpenChange={(open) => {
          if (!open) setShareTarget(null);
        }}
        eligibleVendors={eligibleVendors}
        existingShares={shareTarget ? sharesByLeadId[shareTarget.id] ?? [] : []}
        onShared={handleLeadShared}
      />

      {/* Full Lead Detail Dialog */}
      <LeadDetailDialog
        lead={detailTarget}
        open={Boolean(detailTarget)}
        onOpenChange={(open) => {
          if (!open) setDetailTarget(null);
        }}
        existingShares={detailTarget ? sharesByLeadId[detailTarget.id] ?? [] : []}
        onOpenShareModal={(lead) => setShareTarget(lead as LeadRow)}
        onOpenHistoryModal={(lead) => setHistoryTarget(lead as LeadRow)}
      />

      {/* Lead Sharing History Dialog */}
      <LeadSharingHistoryDialog
        lead={historyTarget}
        open={Boolean(historyTarget)}
        onOpenChange={(open) => {
          if (!open) setHistoryTarget(null);
        }}
        initialHistory={historyTarget ? sharesByLeadId[historyTarget.id] ?? [] : []}
        onOpenShareModal={(lead) => setShareTarget(lead as LeadRow)}
      />
    </div>
  );
}
