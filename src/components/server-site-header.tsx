import { SiteHeader as ClientSiteHeader } from "./site-header";

const defaultGuestAuth = {
  isLoggedIn: false,
  isVendor: false,
  profileHref: "/customer/dashboard",
  profileLabel: "My Account",
  vendorUpgradeHref: "/vendor/upgrade",
  listFleetLabel: "List Your Fleet",
};

export function SiteHeader({
  initialAuth,
}: {
  initialAuth?: typeof defaultGuestAuth | null;
} = {}) {
  // Pure static/ISR safe header: Does not invoke cookies() or database calls,
  // allowing public marketing and SEO pages to be pre-rendered and cached at Edge CDN.
  // The client-side SiteHeader component seamlessly hydrates authenticated state
  // from localStorage and Supabase session upon browser mount.
  return <ClientSiteHeader initialAuth={initialAuth ?? defaultGuestAuth} />;
}

