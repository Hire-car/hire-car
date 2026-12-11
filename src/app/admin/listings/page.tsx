import Link from "next/link";
import { requireAdminRole } from "@/lib/security/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { safeUnstableCache } from "@/lib/cache/safe-cache";
import { Badge } from "@/components/ui/badge";
import { resolveVehicleImage, type VehicleImageRecord } from "@/lib/image-utils";
import { AdminListingsTable, type ListingRow } from "./listings-table";

export const metadata = {
  title: "Vehicle Listing Management",
};

interface AdminListingsPageProps {
  searchParams: Promise<{ status?: string; page?: string }>;
}

const getCachedListingsPageData = safeUnstableCache(
  async (statusFilter: string, page: number, pageSize: number) => {
    const supabase = createAdminClient();
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    let listingsQuery = supabase
      .from("vehicles")
      .select(
        `
        id, slug, title, make, model, year, category, fuel, transmission, seats,
        price_per_day_aud, status, created_at, suspended_at,
        organizations(id, name, slug, status),
        branches(id, name, city, state, status),
        vehicle_images(storage_path, approved, sort_order)
      `,
      )
      .order("created_at", { ascending: false })
      .range(from, to);

    if (statusFilter === "all") {
      listingsQuery = listingsQuery.in("status", ["approved", "pending", "suspended", "rejected"]);
    } else {
      listingsQuery = listingsQuery.eq("status", statusFilter);
    }

    const [listingsRes, pendingRes, approvedRes, suspendedRes, rejectedRes] = await Promise.all([
      listingsQuery,
      supabase.from("vehicles").select("id", { count: "exact", head: true }).eq("status", "pending"),
      supabase.from("vehicles").select("id", { count: "exact", head: true }).eq("status", "approved"),
      supabase.from("vehicles").select("id", { count: "exact", head: true }).eq("status", "suspended"),
      supabase.from("vehicles").select("id", { count: "exact", head: true }).eq("status", "rejected"),
    ]);

    if (listingsRes.error) {
      throw new Error(`Failed to fetch listings: ${listingsRes.error.message}`);
    }

    return {
      listings: listingsRes.data ?? [],
      counts: {
        pending: pendingRes.count ?? 0,
        approved: approvedRes.count ?? 0,
        suspended: suspendedRes.count ?? 0,
        rejected: rejectedRes.count ?? 0,
        total:
          (pendingRes.count ?? 0) +
          (approvedRes.count ?? 0) +
          (suspendedRes.count ?? 0) +
          (rejectedRes.count ?? 0),
      },
    };
  },
  ["admin-listings-page-v1"],
  { revalidate: 60, tags: ["admin-listings", "vehicles"] },
);

export default async function AdminListingsPage({ searchParams }: AdminListingsPageProps) {
  await requireAdminRole(["moderator", "super_admin"]);
  const params = await searchParams;

  const statusFilter = params.status || "all";
  const page = Math.max(1, parseInt(params.page || "1", 10) || 1);
  const pageSize = 20;

  const { listings, counts } = await getCachedListingsPageData(statusFilter, page, pageSize);

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";

  const tableData: ListingRow[] = listings.map((listing) => {
    const org = (listing.organizations as unknown as {
      id: string;
      name: string;
      slug: string;
      status: string;
    }) ?? {
      id: "",
      name: "Unknown",
      slug: "",
      status: "unknown",
    };
    const branch = (listing.branches as unknown as {
      name: string;
      city: string;
      state: string;
      status: string;
    }) ?? {
      name: "Unknown",
      city: "Unknown",
      state: "Unknown",
      status: "unknown",
    };
    const images = (listing.vehicle_images as unknown as VehicleImageRecord[]) ?? [];
    const imageUrl = resolveVehicleImage(supabaseUrl, images, listing.category);

    return {
      id: listing.id,
      slug: listing.slug,
      title: listing.title || `${listing.year} ${listing.make} ${listing.model}`,
      category: listing.category,
      fuel: listing.fuel,
      transmission: listing.transmission,
      seats: listing.seats,
      price_per_day_aud: listing.price_per_day_aud,
      status: listing.status as string,
      image_url: imageUrl,
      vendor_name: org.name,
      vendor_slug: org.slug,
      vendor_status: org.status,
      branch_name: branch.name,
      branch_city: branch.city,
      branch_state: branch.state,
      created_at: listing.created_at,
      suspended_at: listing.suspended_at as string | null,
    };
  });

  const summaryCards = [
    {
      key: "all",
      label: "Total Vehicles",
      count: counts.total,
      accent: "border-border bg-card text-foreground",
    },
    {
      key: "approved",
      label: `Approved: ${counts.approved}`,
      count: counts.approved,
      accent: "border-emerald-200 bg-emerald-50/60 text-emerald-800",
    },
    {
      key: "pending",
      label: `Pending: ${counts.pending}`,
      count: counts.pending,
      accent: "border-amber-200 bg-amber-50/60 text-amber-800",
    },
    {
      key: "suspended",
      label: `Suspended: ${counts.suspended}`,
      count: counts.suspended,
      accent: "border-red-200 bg-red-50/60 text-red-800",
    },
    {
      key: "rejected",
      label: `Rejected: ${counts.rejected}`,
      count: counts.rejected,
      accent: "border-rose-200 bg-rose-50/60 text-rose-800",
    },
  ];

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-border bg-card p-6 shadow-sm">
        <h1 className="text-2xl font-semibold text-foreground">Vehicle Listing Management</h1>
        <p className="mt-2 text-muted-foreground">
          Monitor live vehicle counts by status and approve, suspend, reject, or soft-delete listings. Suspended, rejected, and deleted vehicles are immediately hidden from public search.
        </p>
      </section>

      {/* Dynamic Summary Count Cards */}
      <div
        data-testid="vehicle-status-summary-cards"
        className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3"
      >
        {summaryCards.map((card) => (
          <Link
            key={card.key}
            href={`/admin/listings?status=${card.key}`}
            className={`rounded-xl border p-4 shadow-xs transition-all hover:shadow-md ${card.accent} ${
              statusFilter === card.key ? "ring-2 ring-primary/40" : ""
            }`}
          >
            <div className="text-xs font-semibold uppercase tracking-wider opacity-80">
              {card.label}
            </div>
            <div className="mt-1.5 text-2xl font-extrabold tabular-nums">
              {card.count}
            </div>
          </Link>
        ))}
      </div>

      {/* Status Tabs */}
      <div className="flex gap-2 border-b border-border overflow-x-auto no-scrollbar whitespace-nowrap">
        {[
          { key: "all", label: "All", count: counts.total },
          { key: "approved", label: "Approved", count: counts.approved },
          { key: "pending", label: "Pending", count: counts.pending },
          { key: "suspended", label: "Suspended", count: counts.suspended },
          { key: "rejected", label: "Rejected", count: counts.rejected },
        ].map((tab) => (
          <Link
            key={tab.key}
            href={`/admin/listings?status=${tab.key}`}
            className={`border-b-2 px-4 py-2 text-sm font-medium transition-colors flex items-center ${
              statusFilter === tab.key
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {tab.label}
            {tab.count > 0 && (
              <Badge
                variant={statusFilter === tab.key ? "default" : "outline"}
                className="ml-2"
              >
                {tab.count}
              </Badge>
            )}
          </Link>
        ))}
      </div>

      {/* Listings Table */}
      <AdminListingsTable data={tableData} statusFilter={statusFilter} />

      {/* Pagination Controls */}
      <div className="flex justify-between items-center py-4 text-sm text-muted-foreground">
        <div>Showing page {page}</div>
        <div className="flex gap-2">
          {page > 1 && (
            <Link
              href={`/admin/listings?status=${statusFilter}&page=${page - 1}`}
              className="px-4 py-2 border rounded hover:bg-accent transition-colors"
            >
              Previous
            </Link>
          )}
          {tableData.length === pageSize && (
            <Link
              href={`/admin/listings?status=${statusFilter}&page=${page + 1}`}
              className="px-4 py-2 border rounded hover:bg-accent transition-colors"
            >
              Next
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
