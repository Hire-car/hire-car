import { PricingContent } from "./pricing-content";
import { SiteHeader } from "@/components/server-site-header";
import { SiteFooter } from "@/components/site-footer";

export const metadata = {
  title: "Pricing | Hire Car",
  description: "Simple, transparent pricing for vehicle rental operators.",
};

export const revalidate = 3600;

export default function PricingPage() {
  return (
    <>
      <SiteHeader />
      <PricingContent />
      <SiteFooter />
    </>
  );
}
