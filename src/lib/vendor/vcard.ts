/**
 * Pure RFC 6350 vCard (.vcf) generator for authorized public vendor contact fields.
 * Never includes private account IDs, ABNs, Stripe metadata, or internal notes.
 */
export interface PublicVendorCardData {
  name: string;
  slug: string;
  profileUrl: string;
  city?: string | null;
  state?: string | null;
  phone?: string | null;
  email?: string | null;
  website?: string | null;
}

function escapeVCardValue(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

export function buildVendorVCard(vendor: PublicVendorCardData): string {
  const lines: string[] = [
    "BEGIN:VCARD",
    "VERSION:3.0",
    `FN:${escapeVCardValue(vendor.name.trim())}`,
    `ORG:${escapeVCardValue(vendor.name.trim())}`,
  ];

  if (vendor.phone && vendor.phone.trim()) {
    lines.push(`TEL;TYPE=WORK,VOICE:${escapeVCardValue(vendor.phone.trim())}`);
  }

  if (vendor.email && vendor.email.trim()) {
    lines.push(`EMAIL;TYPE=WORK,INTERNET:${escapeVCardValue(vendor.email.trim())}`);
  }

  if (vendor.website && vendor.website.trim()) {
    lines.push(`URL:${escapeVCardValue(vendor.website.trim())}`);
  }

  lines.push(`URL;TYPE=PROFILE:${escapeVCardValue(vendor.profileUrl.trim())}`);

  if (vendor.city || vendor.state) {
    const city = escapeVCardValue((vendor.city || "").trim());
    const state = escapeVCardValue((vendor.state || "").trim());
    lines.push(`ADR;TYPE=WORK:;;${""};${city};${state};;Australia`);
  }

  lines.push("NOTE:Verified rental operator on HireCar Marketplace Australia");
  lines.push("END:VCARD");

  return `${lines.join("\r\n")}\r\n`;
}
