import type { Metadata } from "next";
import type { ReactNode } from "react";
import { PRIVATE_NOINDEX_ROBOTS } from "@/lib/seo/indexing";

export const metadata: Metadata = {
  robots: PRIVATE_NOINDEX_ROBOTS,
};

export default function AccountLayout({ children }: { children: ReactNode }) {
  return children;
}
