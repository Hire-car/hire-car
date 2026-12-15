import { NextResponse } from "next/server";
import { requireApiAdmin } from "@/lib/security/auth";
import { syncAllApprovedVehiclesToIndex } from "@/lib/search/typesense";

export async function POST() {
  const { response } = await requireApiAdmin();
  if (response) return response;

  const result = await syncAllApprovedVehiclesToIndex();

  return NextResponse.json({ ok: result.errors.length === 0, ...result });
}
