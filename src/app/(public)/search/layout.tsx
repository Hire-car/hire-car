import type { Metadata } from "next";
import { NOINDEX_FOLLOW_ROBOTS } from "@/lib/seo/indexing";

export const metadata: Metadata = {
  title: "Search Vehicles | Hire Car",
  description: "Search and filter through our nationwide inventory of verified rental vehicles.",
  // Filter UI: crawlable so bots follow links to indexable hubs, but kept out
  // of the index (query-string permutations would create thin/duplicate URLs).
  // Self-canonical collapses those permutations to the clean path.
  alternates: { canonical: "/search" },
  robots: NOINDEX_FOLLOW_ROBOTS,
};

export default function SearchLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
