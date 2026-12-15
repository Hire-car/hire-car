import { notFound } from "next/navigation";
import { requireOwnerOrSuperAdmin } from "@/lib/security/auth";
import { getAdminVendorFleetData } from "@/lib/admin/vendor-fleet";
import { AdminVendorFleetManager } from "@/components/admin/vendor-fleet-manager";

export const metadata = {
  title: "Branch Vehicle Management",
};

export const dynamic = "force-dynamic";
export const revalidate = 0;

interface AdminBranchVehiclesPageProps {
  params: Promise<{ branchId: string }>;
  searchParams: Promise<{
    page?: string;
    edit?: string;
    action?: string;
  }>;
}

export default async function AdminBranchVehiclesPage({
  params,
  searchParams,
}: AdminBranchVehiclesPageProps) {
  await requireOwnerOrSuperAdmin("/admin?error=super_admin_only");

  const [{ branchId }, query] = await Promise.all([params, searchParams]);
  const page = Math.max(1, parseInt(query.page || "1", 10) || 1);

  const fleetData = await getAdminVendorFleetData({
    branchId,
    page,
    pageSize: 50,
    editVehicleId: query.edit || null,
  });

  if (!fleetData || !fleetData.lockedBranch) {
    notFound();
  }

  return (
    <AdminVendorFleetManager
      data={fleetData}
      basePath={`/admin/branches/${fleetData.lockedBranch.id}/vehicles`}
      createMode={query.action === "new" && !fleetData.editVehicle}
    />
  );
}
