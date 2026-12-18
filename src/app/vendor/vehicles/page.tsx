import Link from "next/link";
import { VehicleImage } from "@/components/vehicle-image";
import { redirect } from "next/navigation";
import { resolveVehicleImage } from "@/lib/image-utils";
import { requireUser } from "@/lib/security/auth";
import {
  getVendorContext,
  getVehicleLimitInfo,
  fetchVendorContextFromDb,
  invalidateVendorContext,
} from "@/lib/data/vendor";
import { formatBranchDisplayLocation } from "@/lib/locations/format";
import { getOrganizationVehicles, getVehicleFeatures } from "./actions";
import { getVehicleImages } from "./image-actions";
import VehicleForm from "./vehicle-form";
import { DeleteVehicleButton } from "./delete-button";
import { BulkUpload } from "@/components/vendor/bulk-upload";
import { cookies } from "next/headers";
import { organizationHasFeature } from "@/lib/plan-features";
import { Car, MapPin, Tag, Fuel, Settings2, Users, AlertCircle, Edit2, Eye } from "lucide-react";

import { Suspense } from "react";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata = {
  title: "Vehicles",
};

interface VehiclesPageProps {
  searchParams: Promise<{ edit?: string; page?: string }>;
}

async function VehiclesContent({ searchParams }: VehiclesPageProps) {
  const user = await requireUser();
  const params = await searchParams;
  const context = await getVendorContext(user.id);

  if (context.setupError) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-6">
        <h1 className="text-lg font-semibold text-red-800">Setup Required</h1>
        <p className="mt-2 text-red-700">{context.setupError}</p>
      </div>
    );
  }

  let currentContext = context;
  if (currentContext.organizations.length === 0) {
    const directContext = await fetchVendorContextFromDb(user.id);
    if (directContext.organizations.length > 0) {
      currentContext = directContext;
      invalidateVendorContext(user.id);
    } else {
      redirect("/vendor/upgrade");
    }
  }

  const cookieStore = await cookies();
  const selectedOrgId = cookieStore.get("vendor_org_id")?.value || currentContext.organizations[0]?.id;
  const organization = currentContext.organizations.find((o) => o.id === selectedOrgId);

  if (!organization) {
    redirect("/vendor/vehicles");
  }

  const page = parseInt(params.page || "1", 10) || 1;
  const limitInfo = await getVehicleLimitInfo(selectedOrgId);
  const hasBulkUpload = await organizationHasFeature(selectedOrgId, "bulkUpload");
  const canUseAi = await organizationHasFeature(selectedOrgId, "aiSeoContent");
  const { vehicles, totalCount, pageSize } = await getOrganizationVehicles(selectedOrgId, page);

  let editVehicle: ((typeof vehicles)[number] & { features?: string[] }) | null = null;
  let editImages: Awaited<ReturnType<typeof getVehicleImages>> = [];
  if (params.edit) {
    const found = vehicles.find((v) => v.id === params.edit) ?? null;
    if (found) {
      const features = await getVehicleFeatures(params.edit, selectedOrgId);
      editVehicle = { ...found, features };
      editImages = await getVehicleImages(params.edit, selectedOrgId);
    }
  }

  const isAtLimit = !limitInfo.hasActiveSubscription || (limitInfo.hasLimit && limitInfo.currentCount >= (limitInfo.limit ?? 0));
  const usagePercent = limitInfo.limit && limitInfo.limit > 0 ? Math.min((limitInfo.currentCount / limitInfo.limit) * 100, 100) : 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Vehicles</h1>
            <p className="mt-1 text-sm text-slate-500">
              Manage your fleet listings for <span className="font-medium text-slate-700">{organization.name}</span>.
            </p>
          </div>
        </div>

        {/* Plan Usage or Subscription Required / Expired Alert */}
        {!limitInfo.hasActiveSubscription ? (
          <div
            role="alert"
            data-testid="vendor-vehicles-subscription-alert"
            className={`mt-6 rounded-xl border p-5 ${
              totalCount > 0
                ? "border-red-200 bg-red-50"
                : "border-amber-200 bg-amber-50"
            }`}
          >
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div className="flex items-start gap-3">
                <AlertCircle className={`h-5 w-5 shrink-0 mt-0.5 ${totalCount > 0 ? "text-red-600" : "text-amber-600"}`} />
                <div>
                  <h3 className={`text-sm font-bold ${totalCount > 0 ? "text-red-900" : "text-amber-900"}`}>
                    {totalCount > 0
                      ? "Your subscription has expired. Your listings are currently hidden. Renew to reactivate."
                      : "Subscription Required"}
                  </h3>
                  <p className={`mt-1 text-sm ${totalCount > 0 ? "text-red-800" : "text-amber-800"}`}>
                    {totalCount > 0
                      ? "Your vehicles and photographs are preserved safely and will automatically return to public search as soon as your subscription is renewed."
                      : "An active paid subscription is required to add and publish vehicles on the marketplace."}
                  </p>
                </div>
              </div>
              <Link
                href="/vendor/billing"
                className="inline-flex shrink-0 items-center justify-center rounded-xl bg-[#ea580c] px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-orange-600 transition-colors"
              >
                {totalCount > 0 ? "Renew Subscription" : "Choose a Plan"}
              </Link>
            </div>
          </div>
        ) : (
          <div className="mt-6 rounded-xl border border-slate-100 bg-slate-50 p-5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm font-semibold text-slate-700">
                Plan Limit <span className="text-slate-400 font-normal">({limitInfo.planCode})</span>
              </span>
              <span className="text-sm font-medium text-slate-700">
                {limitInfo.currentCount} <span className="text-slate-400 font-normal">/ {limitInfo.limit ?? "∞"} vehicles</span>
              </span>
            </div>
            {limitInfo.hasLimit && (
              <div className="h-2.5 rounded-full bg-slate-200 overflow-hidden">
                <div
                  className={`h-2.5 rounded-full transition-all duration-700 ${isAtLimit ? "bg-red-500" : "bg-gradient-to-r from-blue-500 to-indigo-500"}`}
                  style={{ width: `${usagePercent}%` }}
                />
              </div>
            )}
            {isAtLimit && (
              <div className="mt-3 flex items-start gap-2 text-sm text-red-600 bg-red-50 p-3 rounded-lg border border-red-100">
                <AlertCircle className="h-4.5 w-4.5 shrink-0" />
                <p>You have reached your vehicle limit. <Link href="/vendor/billing" className="font-semibold underline hover:text-red-700">Upgrade your plan</Link> to add more.</p>
              </div>
            )}
          </div>
        )}
      </div>

      {!editVehicle && hasBulkUpload && (
        <BulkUpload
          organizationId={selectedOrgId}
          branches={organization.branches}
        />
      )}
      {!editVehicle && !hasBulkUpload && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
          Bulk upload is available on the <Link href="/vendor/billing" className="font-semibold text-orange-600 hover:underline">Pro plan</Link>.
        </div>
      )}

      {/* Vehicle Form or Subscription Gate */}
      {!editVehicle && !limitInfo.hasActiveSubscription ? (
        <div className="rounded-2xl border-2 border-dashed border-slate-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-orange-50 text-orange-600 mb-4">
            <Car className="h-7 w-7" />
          </div>
          <h2 className="text-lg font-bold text-slate-900">Vehicle Creation Locked</h2>
          <p className="mt-2 text-sm text-slate-600 max-w-md mx-auto">
            Subscribe to Starter ($20/mo), Growth ($49/mo), or Pro ($99/mo) to unlock vehicle listing creation and receive verified customer enquiries.
          </p>
          <div className="mt-6">
            <Link
              href="/vendor/billing"
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#ea580c] to-amber-500 px-6 py-3 text-sm font-bold text-white shadow-md hover:shadow-lg transition-all"
            >
              Subscribe to Start Listing
            </Link>
          </div>
        </div>
      ) : (
        <VehicleForm
          organizationId={selectedOrgId}
          branches={organization.branches}
          isAtLimit={isAtLimit}
          canUseAi={canUseAi}
          editVehicle={editVehicle}
          editImages={editImages}
        />
      )}

      {/* Vehicles List */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="border-b border-slate-100 px-6 py-5 bg-slate-50/50">
          <h2 className="text-base font-semibold text-slate-900">Your Fleet ({totalCount})</h2>
        </div>

        {vehicles.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-slate-100 mb-4">
              <Car className="h-7 w-7 text-slate-400" />
            </div>
            <p className="text-base font-medium text-slate-900">No vehicles yet</p>
            <p className="text-sm text-slate-500 mt-1">Add your first vehicle using the form above.</p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {vehicles.map((vehicle) => {
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              const branch = (vehicle as any).branches;
              const thumbUrl = resolveVehicleImage(
                process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                (vehicle as any).vehicle_images,
                vehicle.category,
              );
              return (
                <div key={vehicle.id} className="p-6 flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between hover:bg-slate-50 transition-colors group">
                  <div className="flex flex-1 gap-4 items-start">
                    <div className="relative h-16 w-24 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-white flex items-center justify-center">
                      <VehicleImage
                        src={thumbUrl}
                        alt={vehicle.title}
                        fill
                        sizes="96px"
                        className="object-contain object-center p-1"
                      />
                    </div>
                    <div className="flex-1 space-y-3 min-w-0">
                      <div className="flex items-center gap-3 flex-wrap">
                        <h3 className="text-sm sm:text-base font-bold text-slate-900 leading-snug">{vehicle.title}</h3>
                        <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wider ${vehicle.status === "approved" ? "bg-emerald-100 text-emerald-700" :
                          vehicle.status === "pending" ? "bg-amber-100 text-amber-700" :
                            "bg-red-100 text-red-700"
                          }`}>
                          {vehicle.status}
                        </span>
                        {(!limitInfo.hasActiveSubscription || (vehicle as { is_public?: boolean | null }).is_public === false) && (
                          <span
                            data-testid="vehicle-hidden-subscription-badge"
                            className="inline-flex items-center rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-xs font-semibold text-red-700"
                          >
                            Hidden (Subscription Inactive)
                          </span>
                        )}
                      </div>

                      {vehicle.status === "pending" && (
                        <div className="flex items-center gap-1.5 text-xs font-medium text-amber-700 bg-amber-50 rounded-lg px-3 py-2 border border-amber-100 w-fit">
                          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                          <span>Pending activation — verify an active branch subscription or await moderation review.</span>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-slate-600">
                        <span className="flex items-center gap-1.5 font-medium text-slate-900">
                          <Tag className="h-4 w-4 text-slate-400" />
                          ${vehicle.price_per_day_aud}/day
                        </span>
                        <span className="flex items-center gap-1.5">
                          <MapPin className="h-4 w-4 text-slate-400" />
                          {formatBranchDisplayLocation(branch) || "—"}
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-2 text-xs text-slate-500">
                        <span className="inline-flex items-center gap-1 bg-slate-100 px-2 py-1 rounded-md">
                          <Car className="h-3.5 w-3.5" /> {vehicle.category}
                        </span>
                        <span className="inline-flex items-center gap-1 bg-slate-100 px-2 py-1 rounded-md">
                          <Users className="h-3.5 w-3.5" /> {vehicle.seats} seats
                        </span>
                        <span className="inline-flex items-center gap-1 bg-slate-100 px-2 py-1 rounded-md">
                          <Settings2 className="h-3.5 w-3.5" /> {vehicle.transmission}
                        </span>
                        <span className="inline-flex items-center gap-1 bg-slate-100 px-2 py-1 rounded-md">
                          <Fuel className="h-3.5 w-3.5" /> {vehicle.fuel}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex gap-2 sm:opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                    <Link
                      href={`/cars/${vehicle.slug}`}
                      target="_blank"
                      className="flex items-center justify-center h-9 w-9 rounded-lg border border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50 hover:text-brand-600 shadow-sm transition-all"
                      title="View Public Listing"
                    >
                      <Eye className="h-4 w-4" />
                    </Link>
                    <Link
                      href={`/vendor/vehicles?edit=${vehicle.id}`}
                      className="flex items-center justify-center h-9 w-9 rounded-lg border border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 shadow-sm transition-all"
                      title="Edit"
                    >
                      <Edit2 className="h-4 w-4" />
                    </Link>
                    <DeleteVehicleButton vehicleId={vehicle.id} organizationId={selectedOrgId} />
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {totalCount > pageSize && (
          <div className="border-t border-slate-100 px-6 py-4 flex items-center justify-between bg-slate-50/50">
            <p className="text-sm text-slate-500 font-medium">
              Showing {((page - 1) * pageSize) + 1} to {Math.min(page * pageSize, totalCount)} of {totalCount} vehicles
            </p>
            <div className="flex gap-2">
              {page > 1 && (
                <Link
                  href={`/vendor/vehicles?page=${page - 1}`}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 shadow-sm transition-colors"
                >
                  Previous
                </Link>
              )}
              {page * pageSize < totalCount && (
                <Link
                  href={`/vendor/vehicles?page=${page + 1}`}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 shadow-sm transition-colors"
                >
                  Next
                </Link>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function VehiclesSkeleton() {
  return (
    <div className="space-y-6 animate-pulse mt-6">
      <div className="h-[200px] rounded-2xl bg-slate-200"></div>
      <div className="h-[400px] rounded-2xl bg-slate-200"></div>
    </div>
  );
}

export default function VendorVehiclesPage(props: VehiclesPageProps) {
  return (
    <Suspense fallback={<VehiclesSkeleton />}>
      <VehiclesContent searchParams={props.searchParams} />
    </Suspense>
  );
}
