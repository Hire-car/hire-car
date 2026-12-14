"use client";

/* eslint-disable @typescript-eslint/no-unused-vars */
import { useState, useMemo, useDeferredValue } from "react";
import Link from "next/link";
import { DataTable, type DataTableColumn } from "@/components/data-table";
import { Badge } from "@/components/ui/badge";
import { Search, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ActionButton } from "@/components/admin/action-button";
import { moderateBranch } from "../actions";
import { TransferBranchDialog } from "./transfer-branch-dialog";

interface BranchRow {
  id: string;
  name: string;
  city: string;
  state: string;
  phone: string;
  status: string;
  vendor_name: string;
  created_at: string;
}

interface AdminBranchesTableProps {
  data: BranchRow[];
  statusFilter?: string;
  canManageVehicles?: boolean;
}

const statusBadgeVariant = (status: string) => {
  switch (status) {
    case "approved": return "success" as const;
    case "pending": return "warning" as const;
    case "suspended":
    case "rejected": return "destructive" as const;
    default: return "outline" as const;
  }
};

export function AdminBranchesTable({
  data,
  statusFilter = "all",
  canManageVehicles = false,
}: AdminBranchesTableProps) {
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);

  const filteredData = useMemo(() => {
    if (!deferredSearch.trim()) return data;
    const q = deferredSearch.toLowerCase();
    return data.filter(
      (b) =>
        b.name.toLowerCase().includes(q) ||
        b.city.toLowerCase().includes(q) ||
        b.vendor_name.toLowerCase().includes(q) ||
        b.state.toLowerCase().includes(q)
    );
  }, [data, deferredSearch]);

  const columns: DataTableColumn<Record<string, unknown>>[] = [
    {
      key: "name",
      label: "Branch",
      sortable: true,
      render: (val) => <span className="font-medium text-foreground">{val as string}</span>,
    },
    {
      key: "vendor_name",
      label: "Vendor",
      sortable: true,
    },
    {
      key: "city",
      label: "City",
      sortable: true,
    },
    {
      key: "state",
      label: "State",
      sortable: true,
    },
    {
      key: "phone",
      label: "Phone",
      render: (val) => (
        <span className="text-sm text-muted-foreground">{(val as string) || "—"}</span>
      ),
    },
    {
      key: "status",
      label: "Status",
      sortable: true,
      render: (val) => (
        <Badge variant={statusBadgeVariant(val as string)}>
          {val as string}
        </Badge>
      ),
    },
    {
      key: "created_at",
      label: "Created",
      sortable: true,
      render: (val) => (
        <span className="text-sm text-muted-foreground">
          {new Date(val as string).toLocaleDateString("en-AU")}
        </span>
      ),
    },
    {
      key: "actions",
      label: "",
      render: (_, row) => {
        return (
          <div className="flex justify-end gap-2">
            {row.status === "pending" && (
              <>
                <ActionButton 
                  action={moderateBranch.bind(null, "approve", row.id as string, "Approved from admin dashboard")}
                  label="Approve"
                  loadingLabel="Approving"
                  variant="default"
                  className="h-8 text-xs badge-glow-success"
                />
              </>
            )}
            {row.status === "approved" && (
              <ActionButton 
                action={moderateBranch.bind(null, "suspend", row.id as string, "Suspended from admin dashboard")}
                label="Suspend"
                loadingLabel="Suspending"
                variant="destructive"
                className="h-8 text-xs"
              />
            )}
            {row.status === "suspended" && (
              <ActionButton 
                action={moderateBranch.bind(null, "restore", row.id as string, "Restored from admin dashboard")}
                label="Restore"
                loadingLabel="Restoring"
                variant="outline"
                className="h-8 text-xs"
              />
            )}
            {canManageVehicles && (
              <Link href={`/admin/branches/${row.id}/vehicles`}>
                <Button variant="outline" size="sm" className="h-8 text-xs">
                  Manage Vehicles
                </Button>
              </Link>
            )}
            <TransferBranchDialog branchId={row.id as string} branchName={row.name as string} />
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
          placeholder="Search by branch name, city, state, or vendor..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full rounded-lg border border-border bg-background pl-10 pr-4 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
        />
      </div>

      {filteredData.length === 0 ? (
        <div className="rounded-xl border border-border bg-card p-8 text-center">
          <p className="text-muted-foreground">
            No {statusFilter === "all" ? "" : `${statusFilter} `}branches found.
          </p>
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
