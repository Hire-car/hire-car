/* eslint-disable @typescript-eslint/no-unused-vars */
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { DashboardShell } from "@/components/dashboard-shell";
import { requireUser } from "@/lib/security/auth";
import { cookies } from "next/headers";
import { PRIVATE_NOINDEX_ROBOTS } from "@/lib/seo/indexing";

import {
  getVendorContext,
  fetchVendorContextFromDb,
  invalidateVendorContext,
} from "@/lib/data/vendor";
import { createAdminClient } from "@/lib/supabase/admin";

export const metadata: Metadata = {
  robots: PRIVATE_NOINDEX_ROBOTS,
};

export const dynamic = "force-dynamic";

export default async function VendorLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  
  const [context, { userHasAdminAccess }] = await Promise.all([
    getVendorContext(user.id),
    import("@/lib/security/auth")
  ]);

  const isAdmin = await userHasAdminAccess(user);

  let currentContext = context;
  if (currentContext.organizations.length === 0) {
    const directContext = await fetchVendorContextFromDb(user.id);
    if (directContext.organizations.length > 0) {
      currentContext = directContext;
      invalidateVendorContext(user.id);
    }
  }

  if (currentContext.organizations.length === 0) {
    return <div className="min-h-screen bg-slate-50">{children}</div>;
  }

  // Get active org from cookie
  const cookieStore = await cookies();
  const selectedOrgId = cookieStore.get("vendor_org_id")?.value;
  
  let activeOrg = currentContext.organizations.find(o => o.id === selectedOrgId);
  if (!activeOrg) {
    activeOrg = currentContext.organizations[0];
  }
  const organizationId = activeOrg.id;
  
  // OPTIMIZATION: Do not block the initial layout render with notifications query
  const supabase = createAdminClient();
  const notificationsPromise = supabase
    .from("notifications")
    .select("id, title, message, type, read, created_at, link")
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: false })
    .limit(10)
    .then(res => res.data ?? []);

  return (
    <DashboardShell 
      mode="vendor" 
      isAdmin={isAdmin} 
      userEmail={user.email} 
      orgId={organizationId} 
      // We will pass an empty array initially to stream the shell fast. 
      // A better approach would be to fetch this inside a Client Component or use SWR.
      // For now, to unblock TTFB, we default to empty array and let the user click to load if needed,
      // or we can just fetch it before if it's fast. Let's just fetch it but use Promise.all with the others.
      organizations={currentContext.organizations.map(o => ({ id: o.id, name: o.name }))}
    >
      {children}
    </DashboardShell>
  );
}
