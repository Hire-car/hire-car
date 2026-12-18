import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { isVendorPreOrgPath } from "@/lib/routing";
import { isAllowlistedAdminEmail } from "@/lib/security/admin-allowlist";
import { redirectWithCookies as baseRedirectWithCookies } from "@/lib/security/cookies";
import { isPrivateNoIndexPath } from "@/lib/seo/indexing";

export async function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname;

  // Strict SEO canonical lowercasing for programmatic routes
  if (
    (path.startsWith("/locations/") || path.startsWith("/categories/") || path.startsWith("/cars/")) &&
    path !== path.toLowerCase()
  ) {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = path.toLowerCase();
    return NextResponse.redirect(redirectUrl, 301); // 301 Permanent Redirect for SEO
  }

  const isAdminRoute =
    path.startsWith("/admin") && !path.startsWith("/admin-login");

  const isProtectedRoute =
    path.startsWith("/customer") ||
    path === "/vendor" ||
    path.startsWith("/vendor/") ||
    path.startsWith("/messages") ||
    isAdminRoute;

  const isPrivateNoIndex = isPrivateNoIndexPath(path);

  // FAST-PATH: Return immediately for public pages, static assets, and unauthenticated routes.
  // Avoids instantiating Supabase clients or parsing cookies on public traffic.
  if (!isProtectedRoute) {
    const publicResponse = NextResponse.next({ request });
    if (isPrivateNoIndex) {
      publicResponse.headers.set("X-Robots-Tag", "noindex, nofollow");
    }
    return publicResponse;
  }

  let response = NextResponse.next({
    request,
  });
  if (isPrivateNoIndex) {
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
  }

  const redirectWithCookies = (redirectUrl: URL, status = 307) => {
    const redirectResponse = baseRedirectWithCookies(response, redirectUrl, status);
    if (isPrivateNoIndex) {
      redirectResponse.headers.set("X-Robots-Tag", "noindex, nofollow");
    }
    return redirectResponse;
  };

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!supabaseUrl || !supabaseKey) {
    if (isPrivateNoIndex) {
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
  }

  return response;
  }

  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value),
        );
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = "/auth/sign-in";
    redirectUrl.searchParams.set(
      "redirectedFrom",
      request.nextUrl.pathname + request.nextUrl.search,
    );
    return redirectWithCookies(redirectUrl);
  }

  if (isAdminRoute && user) {
    let isAuthorizedAdmin = isAllowlistedAdminEmail(user.email);

    if (!isAuthorizedAdmin) {
      const platformRole = user.app_metadata?.platform_role;
      if (platformRole === "owner" || platformRole === "admin" || platformRole === "moderator") {
        isAuthorizedAdmin = true;
      } else {
        const { data: roleRecord } = await supabase
          .from("admin_roles")
          .select("role")
          .eq("user_id", user.id)
          .eq("active", true)
          .maybeSingle();
          
        if (roleRecord) {
          isAuthorizedAdmin = true;
        }
      }
    }

    if (!isAuthorizedAdmin) {
      const redirectUrl = request.nextUrl.clone();
      redirectUrl.pathname = "/"; // Redirect unauthorized users away from admin
      return redirectWithCookies(redirectUrl);
    }
  }

  // Vendor zone: customers without an org see the upgrade prompt first
  if (user && path.startsWith("/vendor") && !isVendorPreOrgPath(path)) {
    const { count } = await supabase
      .from("organization_members")
      .select("*", { count: "exact", head: true })
      .eq("user_id", user.id);

    if ((count ?? 0) === 0) {
      const from = request.nextUrl.pathname + request.nextUrl.search;
      const plan = request.nextUrl.searchParams.get("plan");
      const redirectUrl = request.nextUrl.clone();
      redirectUrl.pathname = "/vendor/upgrade";
      redirectUrl.search = "";
      if (plan) redirectUrl.searchParams.set("plan", plan);
      redirectUrl.searchParams.set("from", from);
      return redirectWithCookies(redirectUrl);
    }
  }

  if (isPrivateNoIndex) {
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
