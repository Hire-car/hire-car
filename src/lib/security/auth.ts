import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { isAllowlistedAdminEmail } from "@/lib/security/admin-allowlist";

type SupabaseUser = {
  id: string;
  email?: string;
  app_metadata?: Record<string, unknown>;
  factors?: unknown[];
};

export const getCurrentUser = cache(async function getCurrentUser() {
  // Fast path for guest users: if no Supabase auth token cookie exists,
  // skip creating the Supabase client and making a network round-trip.
  try {
    const cookieStore = await cookies();
    const allCookies = cookieStore.getAll();
    const hasAuthCookie = allCookies.some(
      (c) =>
        (c.name.startsWith("sb-") && c.name.includes("-auth-token")) ||
        c.name.includes("auth-token") ||
        c.name.startsWith("sb:")
    );
    if (!hasAuthCookie) {
      return null;
    }
  } catch {
    // In contexts where cookies() is unavailable, fall through to client check
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();

  if (error) {
    return null;
  }

  return data.user;
});

export async function requireUser() {
  const user = await getCurrentUser();

  if (!user) {
    redirect("/auth/sign-in");
  }

  return user;
}

export const OWNER_ONLY_ROLES = ["owner", "super_admin"] as const;

export function userHasPlatformRole(
  user: SupabaseUser,
  roles = ["owner", "super_admin", "admin", "moderator", "support", "finance"],
) {
  const platformRole = user.app_metadata?.platform_role;
  return typeof platformRole === "string" && roles.includes(platformRole);
}

/**
 * Single per-request cached lookup of the signed-in user's active admin role.
 * Reused across AdminLayout + page guards (`requireAdmin`, `getUserAdminRole`,
 * `requireOwnerOrSuperAdmin`, `requireAdminRole`) so each admin navigation
 * executes at most ONE `admin_roles` query instead of 3-4 sequential queries.
 */
const getCachedAdminRoleRecord = cache(async function getCachedAdminRoleRecord(
  userId: string,
): Promise<string | null> {
  const supabase = createAdminClient();
  const { data } = await supabase
    .from("admin_roles")
    .select("role")
    .eq("user_id", userId)
    .eq("active", true)
    .maybeSingle();

  return typeof data?.role === "string" ? data.role : null;
});

async function userHasAdminRoleRecord(
  userId: string,
  roles?: string[],
) {
  const role = await getCachedAdminRoleRecord(userId);
  if (!role) return false;
  if (roles && roles.length > 0) {
    return roles.includes(role);
  }
  return true;
}

export const userHasAdminAccess = cache(async function userHasAdminAccess(user: SupabaseUser) {
  if (isAllowlistedAdminEmail(user.email)) return true;
  if (userHasPlatformRole(user)) return true;
  return userHasAdminRoleRecord(user.id);
});

export const getUserAdminRole = cache(async function getUserAdminRole(user: SupabaseUser): Promise<string> {
  if (isAllowlistedAdminEmail(user.email)) return "super_admin";

  const dbRole = await getCachedAdminRoleRecord(user.id);
  if (dbRole) return dbRole;

  const platformRole = user.app_metadata?.platform_role;
  if (platformRole === "owner" || platformRole === "super_admin") {
    return platformRole;
  }
  if (platformRole === "admin") {
    return "admin";
  }

  return "viewer";
});

export const userIsOwnerOrSuperAdmin = cache(async function userIsOwnerOrSuperAdmin(
  user: SupabaseUser,
): Promise<boolean> {
  if (isAllowlistedAdminEmail(user.email)) return true;

  const hasOwnerRoleRow = await userHasAdminRoleRecord(user.id, [
    ...OWNER_ONLY_ROLES,
  ]);
  if (hasOwnerRoleRow) return true;

  return userHasPlatformRole(user, [...OWNER_ONLY_ROLES]);
});

export async function requireOwnerOrSuperAdmin(
  redirectTo = "/admin?error=owner_only",
) {
  const user = await requireUser();

  if (!(await userIsOwnerOrSuperAdmin(user))) {
    redirect(redirectTo);
  }

  return user;
}

export async function requireAdmin() {
  const user = await requireUser();

  if (!(await userHasAdminAccess(user))) {
    redirect("/customer/dashboard");
  }

  return user;
}

export async function requireAdminRole(allowedRoles: string[]) {
  const user = await requireUser();

  // Check if they have an active admin role record for these specific roles
  // or if they are an owner/admin (who can do everything)
  const isGlobalAdmin = await userHasAdminRoleRecord(user.id, ["owner", "admin", "super_admin"]);
  if (isGlobalAdmin || isAllowlistedAdminEmail(user.email)) {
    return user;
  }

  const hasSpecificRole = await userHasAdminRoleRecord(user.id, allowedRoles);
  if (!hasSpecificRole && !userHasPlatformRole(user, allowedRoles)) {
    redirect("/customer/dashboard");
  }

  return user;
}

export async function requireApiUser() {
  const user = await getCurrentUser();

  if (!user) {
    return {
      user: null,
      response: NextResponse.json({ error: "Authentication required" }, { status: 401 }),
    };
  }

  return { user, response: null };
}

export async function requireApiAdmin() {
  const { user, response } = await requireApiUser();

  if (!user) {
    return { user: null, response };
  }

  if (!(await userHasAdminAccess(user))) {
    return {
      user: null,
      response: NextResponse.json({ error: "Admin access required" }, { status: 403 }),
    };
  }

  return { user, response: null };
}
