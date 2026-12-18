import type { Metadata } from "next";
import { SEO_BASE_URL } from "./constants";

/**
 * Default robots policy for all published, eligible public marketplace pages.
 * Ensures newly published locations, suburbs, vendor profiles, vehicles, and blog
 * posts automatically become indexable without manual developer intervention.
 */
export const PUBLIC_INDEX_ROBOTS: NonNullable<Metadata["robots"]> = {
  index: true,
  follow: true,
  googleBot: {
    index: true,
    follow: true,
    "max-video-preview": -1,
    "max-image-preview": "large",
    "max-snippet": -1,
  },
};

/**
 * Robots policy for crawlable public utility/filtered/empty pages that should
 * pass link equity but stay out of the search index.
 */
export const NOINDEX_FOLLOW_ROBOTS: NonNullable<Metadata["robots"]> = {
  index: false,
  follow: true,
  googleBot: {
    index: false,
    follow: true,
  },
};

/**
 * Strict robots policy for private, authenticated, administrative, auth, and
 * draft routes.
 */
export const PRIVATE_NOINDEX_ROBOTS: NonNullable<Metadata["robots"]> = {
  index: false,
  follow: false,
  googleBot: {
    index: false,
    follow: false,
  },
};

export interface PublicPageRobotsInput {
  /** Whether the entity/page is in a published/approved state (default true). */
  isPublished?: boolean;
  /** Whether the page meets eligibility criteria for indexing (default true). */
  isEligible?: boolean;
  /** Whether URL query filters/parameterized facets are active (default false). */
  hasFilters?: boolean;
}

/**
 * Central SEO indexability resolver for all public routes.
 */
export function getPublicPageRobots(
  input: PublicPageRobotsInput = {},
): NonNullable<Metadata["robots"]> {
  const { isPublished = true, isEligible = true, hasFilters = false } = input;
  if (!isPublished) {
    return PRIVATE_NOINDEX_ROBOTS;
  }
  if (!isEligible || hasFilters) {
    return NOINDEX_FOLLOW_ROBOTS;
  }
  return PUBLIC_INDEX_ROBOTS;
}

/**
 * Builds a clean, self-referencing canonical URL on https://www.hirecarmarketplace.com.au.
 * Strips query parameters, hashes, and trailing slashes (preserving root `/`).
 */
export function buildCanonicalUrl(pathname: string): string {
  const withoutOrigin = pathname
    .trim()
    .replace(/^https?:\/\/[^/]+/i, "")
    .split(/[?#]/)[0];

  const normalizedPath = withoutOrigin.startsWith("/")
    ? withoutOrigin
    : `/${withoutOrigin}`;

  const collapsed = normalizedPath.replace(/\/{2,}/g, "/");
  const trimmed =
    collapsed.length > 1 && collapsed.endsWith("/")
      ? collapsed.slice(0, -1)
      : collapsed;

  if (trimmed === "/") {
    return SEO_BASE_URL;
  }

  return `${SEO_BASE_URL}${trimmed.toLowerCase()}`;
}

const PRIVATE_ROUTE_PREFIXES = [
  "/admin",
  "/admin-login",
  "/vendor",
  "/customer",
  "/messages",
  "/auth",
  "/account",
  "/api",
] as const;

/**
 * Returns true if the pathname belongs to a private/protected zone that MUST
 * carry `X-Robots-Tag: noindex, nofollow`.
 *
 * Uses strict segment boundaries so public `/vendors/[slug]` NEVER matches `/vendor`.
 */
export function isPrivateNoIndexPath(pathname: string): boolean {
  const clean = pathname.split(/[?#]/)[0].toLowerCase();
  return PRIVATE_ROUTE_PREFIXES.some(
    (prefix) => clean === prefix || clean.startsWith(`${prefix}/`),
  );
}

/**
 * Guard used by dynamic XML sitemap generation to guarantee private paths,
 * parameterized search URLs, or query strings can never enter a sitemap.
 */
export function isCrawlablePublicSitemapPath(pathname: string): boolean {
  if (!pathname || pathname.includes("?") || pathname.includes("#")) {
    return false;
  }
  const clean = pathname.toLowerCase();
  if (clean === "/search" || clean.startsWith("/search/")) {
    return false;
  }
  if (isPrivateNoIndexPath(clean)) {
    return false;
  }
  return true;
}
