import { notFound } from "next/navigation";
import { requireOwnerOrSuperAdmin } from "@/lib/security/auth";
import { getAdminVendorFleetData } from "@/lib/admin/vendor-fleet";
import { AdminVendorFleetManager } from "@/components/admin/vendor-fleet-manager";

export const metadata = {
  title: "Vendor Fleet Management",
};

export const dynamic = "force-dynamic";
export const revalidate = 0;

interface AdminVendorListingsPageProps {
  params: Promise<{ vendorId: string }>;
  searchParams: Promise<{
    branchId?: string;
    page?: string;
    edit?: string;
    action?: string;
  }>;
}

export default async function AdminVendorListingsPage({
  params,
  searchParams,
}: AdminVendorListingsPageProps) {
  await requireOwnerOrSuperAdmin("/admin?error=super_admin_only");

  const [{ vendorId }, query] = await Promise.all([params, searchParams]);
  const page = Math.max(1, parseInt(query.page || "1", 10) || 1);

  const fleetData = await getAdminVendorFleetData({
    vendorId,
    filterBranchId: query.branchId || null,
    page,
    pageSize: 50,
    editVehicleId: query.edit || null,
  });

  if (!fleetData) {
    notFound();
  }

  return (
    <AdminVendorFleetManager
      data={fleetData}
      basePath={`/admin/vendors/${fleetData.vendor.id}/listings`}
      createMode={query.action === "new" && !fleetData.editVehicle}
    />
  );
}
