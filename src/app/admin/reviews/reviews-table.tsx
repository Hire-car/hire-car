"use client";

/* eslint-disable @next/next/no-img-element */
import { useState, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DataTable, type DataTableColumn } from "@/components/data-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Search,
  Star,
  Plus,
  Pencil,
  Eye,
  Trash2,
  RotateCcw,
  CheckCircle2,
  EyeOff,
  ShieldCheck,
  Loader2,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { formatAustralianDate } from "@/lib/date-utils";
import {
  createAdminReviewAction,
  updateAdminReviewAction,
  toggleReviewPublishAction,
  softDeleteReviewAction,
  restoreReviewAction,
} from "./actions";

export interface AdminReviewRow {
  id: string;
  customer_name: string;
  reviewer_avatar_url: string | null;
  rating: number;
  body: string;
  status: string;
  organization_id: string;
  vendor_name: string;
  vendor_slug: string;
  vehicle_id: string | null;
  vehicle_title: string;
  review_date: string;
  created_at: string;
  review_source: string;
  booking_reference: string | null;
  is_verified: boolean;
  created_by_label: string;
  is_deleted: boolean;
  moderation_note: string | null;
}

export interface VendorOption {
  id: string;
  name: string;
  slug: string;
}

export interface VehicleOption {
  id: string;
  title: string;
  organizationId: string;
}

interface AdminReviewsTableProps {
  data: AdminReviewRow[];
  statusFilter: string;
  vendors: VendorOption[];
  vehicles: VehicleOption[];
}

const SOURCE_LABELS: Record<string, string> = {
  customer_web: "Customer Web",
  booking_enquiry: "Booking Enquiry",
  admin_entry: "Admin Entry",
  google_verified: "Google Review",
  email_feedback: "Email Feedback",
  phone_feedback: "Phone Feedback",
};

const statusBadgeClass = (status: string) => {
  switch (status) {
    case "approved":
      return "bg-emerald-100 text-emerald-800 border-emerald-200";
    case "pending":
      return "bg-amber-100 text-amber-800 border-amber-200";
    case "rejected":
      return "bg-red-100 text-red-800 border-red-200";
    case "deleted":
      return "bg-slate-200 text-slate-700 border-slate-300";
    default:
      return "bg-slate-100 text-slate-600 border-slate-200";
  }
};

function getInitials(name?: string | null): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function toDateInputValue(iso: string | null | undefined): string {
  if (!iso) return new Date().toISOString().slice(0, 10);
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return new Date().toISOString().slice(0, 10);
  return d.toISOString().slice(0, 10);
}

export function AdminReviewsTable({
  data,
  statusFilter,
  vendors,
  vehicles,
}: AdminReviewsTableProps) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [ratingFilter, setRatingFilter] = useState<string>("all");
  const [vendorFilter, setVendorFilter] = useState<string>("all");
  const [vehicleFilter, setVehicleFilter] = useState<string>("all");
  const [dateFilter, setDateFilter] = useState<string>("all");

  // Modals
  const [viewingReview, setViewingReview] = useState<AdminReviewRow | null>(null);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingReview, setEditingReview] = useState<AdminReviewRow | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<AdminReviewRow | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Add / Edit form state
  const [customerName, setCustomerName] = useState("");
  const [reviewerAvatarUrl, setReviewerAvatarUrl] = useState("");
  const [rating, setRating] = useState(5);
  const [body, setBody] = useState("");
  const [organizationId, setOrganizationId] = useState(vendors[0]?.id || "");
  const [vehicleId, setVehicleId] = useState("");
  const [reviewedAt, setReviewedAt] = useState(() => new Date().toISOString().slice(0, 10));
  const [reviewSource, setReviewSource] = useState<
    "customer_web" | "booking_enquiry" | "admin_entry" | "google_verified" | "email_feedback" | "phone_feedback"
  >("admin_entry");
  const [bookingReference, setBookingReference] = useState("");
  const [status, setStatus] = useState<"pending" | "approved" | "rejected">("approved");
  const [moderationNote, setModerationNote] = useState("");
  const [authenticityConfirmed, setAuthenticityConfirmed] = useState(false);
  const [editReason, setEditReason] = useState("");
  const [isSubmittingForm, setIsSubmittingForm] = useState(false);
  const [referenceTimeMs] = useState(() => Date.now());

  const vendorVehicles = useMemo(
    () => vehicles.filter((v) => v.organizationId === organizationId),
    [vehicles, organizationId],
  );

  const filterVehicles = useMemo(
    () =>
      vendorFilter === "all"
        ? vehicles
        : vehicles.filter((v) => v.organizationId === vendorFilter),
    [vehicles, vendorFilter],
  );

  const filteredData = useMemo(() => {
    return data.filter((r) => {
      if (ratingFilter !== "all" && r.rating !== Number(ratingFilter)) return false;
      if (vendorFilter !== "all" && r.organization_id !== vendorFilter) return false;
      if (vehicleFilter !== "all" && (r.vehicle_id || "") !== vehicleFilter) return false;
      if (dateFilter !== "all") {
        const ts = new Date(r.review_date).getTime();
        const days = Number(dateFilter);
        if (referenceTimeMs - ts > days * 24 * 60 * 60 * 1000) return false;
      }
      if (search.trim()) {
        const q = search.toLowerCase();
        const matches =
          (r.customer_name ?? "").toLowerCase().includes(q) ||
          (r.vendor_name ?? "").toLowerCase().includes(q) ||
          (r.vehicle_title ?? "").toLowerCase().includes(q) ||
          (r.body ?? "").toLowerCase().includes(q);
        if (!matches) return false;
      }
      return true;
    });
  }, [data, search, ratingFilter, vendorFilter, vehicleFilter, dateFilter, referenceTimeMs]);

  const openAddModal = () => {
    setCustomerName("");
    setReviewerAvatarUrl("");
    setRating(5);
    setBody("");
    setOrganizationId(vendors[0]?.id || "");
    setVehicleId("");
    setReviewedAt(new Date().toISOString().slice(0, 10));
    setReviewSource("admin_entry");
    setBookingReference("");
    setStatus("approved");
    setModerationNote("");
    setAuthenticityConfirmed(false);
    setIsAddOpen(true);
  };

  const openEditModal = (row: AdminReviewRow) => {
    setCustomerName(row.customer_name);
    setReviewerAvatarUrl(row.reviewer_avatar_url || "");
    setRating(row.rating);
    setBody(row.body);
    setOrganizationId(row.organization_id);
    setVehicleId(row.vehicle_id || "");
    setReviewedAt(toDateInputValue(row.review_date));
    setReviewSource(
      (row.review_source as typeof reviewSource) || "admin_entry",
    );
    setBookingReference(row.booking_reference || "");
    setStatus(
      row.status === "approved" || row.status === "pending" || row.status === "rejected"
        ? row.status
        : "pending",
    );
    setModerationNote(row.moderation_note || "");
    setEditReason("");
    setEditingReview(row);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingForm) return;
    if (!authenticityConfirmed) {
      toast.error("Please confirm the review is genuine and permission to publish exists.");
      return;
    }

    setIsSubmittingForm(true);
    try {
      const res = await createAdminReviewAction({
        customerName,
        reviewerAvatarUrl: reviewerAvatarUrl || null,
        rating,
        body,
        organizationId,
        vehicleId: vehicleId || null,
        reviewedAt,
        reviewSource,
        bookingReference: bookingReference || null,
        status,
        moderationNote: moderationNote || null,
        authenticityConfirmed: true,
      });

      if (!res.success) {
        toast.error(res.error || "Failed to add review");
        return;
      }

      toast.success(
        res.isVerified
          ? "Review added and verified against booking/enquiry record."
          : "Review added successfully.",
      );
      setIsAddOpen(false);
      router.refresh();
    } finally {
      setIsSubmittingForm(false);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingReview || isSubmittingForm) return;
    if (editReason.trim().length < 3) {
      toast.error("Please enter a brief audit reason for this edit.");
      return;
    }

    setIsSubmittingForm(true);
    try {
      const res = await updateAdminReviewAction({
        reviewId: editingReview.id,
        customerName,
        reviewerAvatarUrl: reviewerAvatarUrl || null,
        rating,
        body,
        organizationId,
        vehicleId: vehicleId || null,
        reviewedAt,
        reviewSource,
        bookingReference: bookingReference || null,
        status,
        moderationNote: moderationNote || null,
        editReason,
      });

      if (!res.success) {
        toast.error(res.error || "Failed to update review");
        return;
      }

      toast.success("Review updated and recorded in audit log.");
      setEditingReview(null);
      router.refresh();
    } finally {
      setIsSubmittingForm(false);
    }
  };

  const handleTogglePublish = async (row: AdminReviewRow, publish: boolean) => {
    setBusyId(row.id);
    try {
      const res = await toggleReviewPublishAction(
        row.id,
        publish,
        publish ? "Published from admin dashboard" : "Unpublished from admin dashboard",
      );
      if (!res.success) {
        toast.error(res.error || "Failed to update review status");
        return;
      }
      toast.success(publish ? "Review published publicly." : "Review unpublished.");
      router.refresh();
    } finally {
      setBusyId(null);
    }
  };

  const handleSoftDelete = async () => {
    if (!confirmDelete) return;
    setBusyId(confirmDelete.id);
    try {
      const res = await softDeleteReviewAction(
        confirmDelete.id,
        "Soft-deleted from admin reviews dashboard",
      );
      if (!res.success) {
        toast.error(res.error || "Failed to delete review");
        return;
      }
      toast.success("Review soft-deleted and removed from public averages.");
      setConfirmDelete(null);
      router.refresh();
    } finally {
      setBusyId(null);
    }
  };

  const handleRestore = async (row: AdminReviewRow) => {
    setBusyId(row.id);
    try {
      const res = await restoreReviewAction(row.id, "pending");
      if (!res.success) {
        toast.error(res.error || "Failed to restore review");
        return;
      }
      toast.success("Review restored to Pending moderation queue.");
      router.refresh();
    } finally {
      setBusyId(null);
    }
  };

  const columns: DataTableColumn<Record<string, unknown>>[] = [
    {
      key: "customer_name",
      label: "Reviewer",
      sortable: true,
      render: (_val, rawRow) => {
        const row = rawRow as unknown as AdminReviewRow;
        return (
          <div className="flex items-center gap-2.5 min-w-[140px]">
            {row.reviewer_avatar_url ? (
              <img
                src={row.reviewer_avatar_url}
                alt={row.customer_name}
                className="h-8 w-8 rounded-full object-cover border border-border shrink-0"
              />
            ) : (
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 border border-slate-200 text-xs font-bold text-slate-700">
                {getInitials(row.customer_name)}
              </div>
            )}
            <div className="min-w-0">
              <div className="font-medium text-foreground truncate">{row.customer_name}</div>
              {row.is_verified && (
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700">
                  <ShieldCheck className="h-3 w-3" /> Verified booking
                </span>
              )}
            </div>
          </div>
        );
      },
    },
    {
      key: "rating",
      label: "Rating",
      sortable: true,
      render: (val) => (
        <div className="flex items-center gap-1 whitespace-nowrap">
          <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
          <span className="text-sm font-semibold">{val as number}/5</span>
        </div>
      ),
    },
    {
      key: "body",
      label: "Review Preview",
      render: (val) => (
        <p className="max-w-[240px] truncate text-sm text-muted-foreground">{val as string}</p>
      ),
    },
    {
      key: "vendor_name",
      label: "Vendor",
      sortable: true,
      render: (_val, row) => (
        <Link href={`/vendors/${row.vendor_slug}`} className="text-primary hover:underline text-sm font-medium">
          {row.vendor_name as string}
        </Link>
      ),
    },
    {
      key: "vehicle_title",
      label: "Vehicle",
      sortable: true,
      render: (val) => <span className="text-sm text-foreground">{val as string}</span>,
    },
    {
      key: "review_date",
      label: "Review Date",
      sortable: true,
      render: (val) => (
        <span className="text-xs text-muted-foreground whitespace-nowrap">
          {formatAustralianDate(val as string)}
        </span>
      ),
    },
    {
      key: "status",
      label: "Status",
      sortable: true,
      render: (val) => (
        <span
          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold capitalize ${statusBadgeClass(val as string)}`}
        >
          {(val as string) === "approved" ? "Published" : (val as string)}
        </span>
      ),
    },
    {
      key: "review_source",
      label: "Source",
      render: (val) => (
        <span className="text-xs text-muted-foreground whitespace-nowrap">
          {SOURCE_LABELS[val as string] || (val as string)}
        </span>
      ),
    },
    {
      key: "created_by_label",
      label: "Created By",
      render: (val) => <span className="text-xs text-muted-foreground">{val as string}</span>,
    },
    {
      key: "id",
      label: "Actions",
      render: (_val, rawRow) => {
        const row = rawRow as unknown as AdminReviewRow;
        const isBusy = busyId === row.id;
        return (
          <div className="flex items-center gap-1.5 whitespace-nowrap">
            <Button
              variant="outline"
              size="sm"
              className="h-8 px-2"
              title="View full review"
              aria-label={`View review by ${row.customer_name}`}
              onClick={() => setViewingReview(row)}
            >
              <Eye className="h-3.5 w-3.5" />
            </Button>
            {!row.is_deleted && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 px-2"
                  title="Edit review"
                  aria-label={`Edit review by ${row.customer_name}`}
                  onClick={() => openEditModal(row)}
                >
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
                {row.status === "approved" ? (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isBusy}
                    className="h-8 px-2.5 text-xs text-amber-700 border-amber-200 hover:bg-amber-50"
                    onClick={() => handleTogglePublish(row, false)}
                  >
                    <EyeOff className="h-3.5 w-3.5 mr-1" />
                    Unpublish
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isBusy}
                    className="h-8 px-2.5 text-xs text-emerald-700 border-emerald-200 hover:bg-emerald-50"
                    onClick={() => handleTogglePublish(row, true)}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                    Publish
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isBusy}
                  className="h-8 px-2 text-red-600 border-red-200 hover:bg-red-50"
                  title="Delete review"
                  aria-label={`Delete review by ${row.customer_name}`}
                  onClick={() => setConfirmDelete(row)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </>
            )}
            {row.is_deleted && (
              <Button
                variant="outline"
                size="sm"
                disabled={isBusy}
                className="h-8 px-2.5 text-xs text-blue-700 border-blue-200 hover:bg-blue-50"
                onClick={() => handleRestore(row)}
              >
                <RotateCcw className="h-3.5 w-3.5 mr-1" />
                Restore
              </Button>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-4">
      {/* Toolbar: Filters + Add Review CTA */}
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 shadow-xs lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <input
              type="text"
              placeholder="Search reviewer, vendor, vehicle, or text..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-lg border border-border bg-background pl-9 pr-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
            />
          </div>

          <select
            aria-label="Filter by rating"
            value={ratingFilter}
            onChange={(e) => setRatingFilter(e.target.value)}
            className="rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
          >
            <option value="all">All Ratings</option>
            <option value="5">5 Stars</option>
            <option value="4">4 Stars</option>
            <option value="3">3 Stars</option>
            <option value="2">2 Stars</option>
            <option value="1">1 Star</option>
          </select>

          <select
            aria-label="Filter by vendor"
            value={vendorFilter}
            onChange={(e) => {
              setVendorFilter(e.target.value);
              setVehicleFilter("all");
            }}
            className="rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground max-w-[200px]"
          >
            <option value="all">All Vendors</option>
            {vendors.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by vehicle"
            value={vehicleFilter}
            onChange={(e) => setVehicleFilter(e.target.value)}
            className="rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground max-w-[200px]"
          >
            <option value="all">All Vehicles</option>
            {filterVehicles.map((v) => (
              <option key={v.id} value={v.id}>
                {v.title}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
          >
            <option value="all">All Dates</option>
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
          </select>
        </div>

        <Button onClick={openAddModal} className="shrink-0 bg-[#ea580c] hover:bg-[#c2410c] text-white">
          <Plus className="h-4 w-4 mr-1.5" />
          Add Review
        </Button>
      </div>

      {filteredData.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-12 text-center">
          <p className="text-muted-foreground font-medium">
            No {statusFilter === "all" ? "" : statusFilter} reviews match your current filters.
          </p>
        </div>
      ) : (
        <div className="rounded-2xl border border-border bg-card shadow-sm overflow-hidden">
          <DataTable
            columns={columns}
            data={filteredData as unknown as Record<string, unknown>[]}
            pageSize={20}
            pageSizeOptions={[10, 20, 50]}
          />
        </div>
      )}

      {/* View Details Dialog */}
      <Dialog open={Boolean(viewingReview)} onOpenChange={(o) => !o && setViewingReview(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Review Details</DialogTitle>
            <DialogDescription>
              {viewingReview?.vendor_name} · {viewingReview?.vehicle_title}
            </DialogDescription>
          </DialogHeader>
          {viewingReview && (
            <div className="space-y-4 text-sm">
              <div className="flex items-center justify-between">
                <div className="font-semibold text-foreground">{viewingReview.customer_name}</div>
                <Badge variant="outline">
                  {viewingReview.rating}/5 ★ · {viewingReview.is_verified ? "Verified" : "Unverified"}
                </Badge>
              </div>
              <p className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-slate-700 leading-relaxed whitespace-pre-line">
                {viewingReview.body}
              </p>
              <dl className="grid grid-cols-2 gap-2 text-xs text-muted-foreground">
                <div>
                  <dt className="font-semibold text-foreground">Review Date</dt>
                  <dd>{formatAustralianDate(viewingReview.review_date)}</dd>
                </div>
                <div>
                  <dt className="font-semibold text-foreground">Source</dt>
                  <dd>{SOURCE_LABELS[viewingReview.review_source] || viewingReview.review_source}</dd>
                </div>
                <div>
                  <dt className="font-semibold text-foreground">Booking Reference</dt>
                  <dd>{viewingReview.booking_reference || "None"}</dd>
                </div>
                <div>
                  <dt className="font-semibold text-foreground">Created By</dt>
                  <dd>{viewingReview.created_by_label}</dd>
                </div>
              </dl>
              {viewingReview.moderation_note && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  <strong className="block mb-1">Private Admin Note (never shown publicly):</strong>
                  {viewingReview.moderation_note}
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Add / Edit Review Dialog */}
      <Dialog
        open={isAddOpen || Boolean(editingReview)}
        onOpenChange={(open) => {
          if (!open && !isSubmittingForm) {
            setIsAddOpen(false);
            setEditingReview(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingReview ? "Edit Customer Review" : "Add Genuine Customer Review"}</DialogTitle>
            <DialogDescription>
              {editingReview
                ? "Updates are logged with before/after snapshots in the admin audit trail."
                : "Verified badge is only enabled when a matching booking or enquiry reference is validated server-side."}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={editingReview ? handleEditSubmit : handleCreateSubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="font-medium text-foreground">Customer Display Name *</span>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                  placeholder="e.g. Simone M."
                />
              </label>

              <label className="block text-sm">
                <span className="font-medium text-foreground">Star Rating (1–5) *</span>
                <select
                  value={rating}
                  onChange={(e) => setRating(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                >
                  {[5, 4, 3, 2, 1].map((n) => (
                    <option key={n} value={n}>
                      {n} Star{n > 1 ? "s" : ""}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="font-medium text-foreground">Vendor *</span>
                <select
                  required
                  value={organizationId}
                  onChange={(e) => {
                    setOrganizationId(e.target.value);
                    setVehicleId("");
                  }}
                  className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                >
                  <option value="">Select vendor...</option>
                  {vendors.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-sm">
                <span className="font-medium text-foreground">Vehicle (Optional)</span>
                <select
                  value={vehicleId}
                  onChange={(e) => setVehicleId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                >
                  <option value="">General vendor review</option>
                  {vendorVehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.title}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="block text-sm">
              <span className="font-medium text-foreground">Review Text *</span>
              <textarea
                required
                minLength={10}
                maxLength={2000}
                rows={4}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                placeholder="Enter exact genuine customer feedback..."
              />
            </label>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="block text-sm">
                <span className="font-medium text-foreground">Feedback Date</span>
                <input
                  type="date"
                  value={reviewedAt}
                  onChange={(e) => setReviewedAt(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                />
              </label>

              <label className="block text-sm">
                <span className="font-medium text-foreground">Review Source</span>
                <select
                  value={reviewSource}
                  onChange={(e) => setReviewSource(e.target.value as typeof reviewSource)}
                  className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                >
                  {Object.entries(SOURCE_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-sm">
                <span className="font-medium text-foreground">Publication Status</span>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as typeof status)}
                  className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                >
                  <option value="approved">Published</option>
                  <option value="pending">Pending</option>
                  <option value="rejected">Rejected</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="font-medium text-foreground">Authorized Avatar URL (Optional)</span>
                <input
                  type="url"
                  value={reviewerAvatarUrl}
                  onChange={(e) => setReviewerAvatarUrl(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                  placeholder="https://... (leave blank for initials)"
                />
              </label>

              <label className="block text-sm">
                <span className="font-medium text-foreground">Booking / Lead UUID (Optional)</span>
                <input
                  type="text"
                  value={bookingReference}
                  onChange={(e) => setBookingReference(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                  placeholder="UUID verified server-side"
                />
              </label>
            </div>

            <label className="block text-sm">
              <span className="font-medium text-foreground">Private Moderation Note (Internal Only)</span>
              <textarea
                rows={2}
                maxLength={1000}
                value={moderationNote}
                onChange={(e) => setModerationNote(e.target.value)}
                className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                placeholder="Source email / permission notes (never exposed publicly)"
              />
            </label>

            {editingReview ? (
              <label className="block text-sm">
                <span className="font-medium text-foreground">Reason for Edit (Audit Log) *</span>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={500}
                  value={editReason}
                  onChange={(e) => setEditReason(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                  placeholder="e.g. Linked correct vehicle or corrected spelling"
                />
              </label>
            ) : (
              <label className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <input
                  type="checkbox"
                  checked={authenticityConfirmed}
                  onChange={(e) => setAuthenticityConfirmed(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-amber-400"
                />
                <span>
                  I confirm this customer feedback is genuine and permission exists to publish it on HireCar Marketplace.
                </span>
              </label>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={isSubmittingForm}
                onClick={() => {
                  setIsAddOpen(false);
                  setEditingReview(null);
                }}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmittingForm} className="bg-[#ea580c] hover:bg-[#c2410c] text-white">
                {isSubmittingForm && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}
                {editingReview ? "Save Changes" : "Create Review"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Soft-Delete Confirmation Dialog */}
      <Dialog open={Boolean(confirmDelete)} onOpenChange={(o) => !o && setConfirmDelete(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Soft-Delete Review?</DialogTitle>
            <DialogDescription>
              This review by <strong>{confirmDelete?.customer_name}</strong> will be immediately removed from public pages and rating averages, and moved to the Deleted tab where it can be restored later.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDelete(null)} disabled={Boolean(busyId)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={handleSoftDelete}
              disabled={Boolean(busyId)}
            >
              {busyId ? "Deleting..." : "Confirm Soft Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
