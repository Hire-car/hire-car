"use client";

/* eslint-disable @next/next/no-img-element */
import { useRef, useState } from "react";
import { QRCodeSVG, QRCodeCanvas } from "qrcode.react";
import {
  BadgeCheck,
  MapPin,
  Phone,
  Mail,
  Globe,
  Star,
  Share2,
  Copy,
  Check,
  Download,
  UserPlus,
} from "lucide-react";
import { toast } from "sonner";
import { buildVendorVCard } from "@/lib/vendor/vcard";

export interface VendorDigitalCardProps {
  name: string;
  slug: string;
  profileUrl: string;
  logoUrl?: string | null;
  verified: boolean;
  city?: string | null;
  state?: string | null;
  phone?: string | null;
  email?: string | null;
  website?: string | null;
  averageRating?: number | null;
  reviewCount?: number;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "HC";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function normalizeWebsiteDisplay(url: string): string {
  return url.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
}

export function VendorDigitalCard({
  name,
  slug,
  profileUrl,
  logoUrl,
  verified,
  city,
  state,
  phone,
  email,
  website,
  averageRating,
  reviewCount = 0,
}: VendorDigitalCardProps) {
  const [copied, setCopied] = useState(false);
  const [logoErrored, setLogoErrored] = useState(false);
  const qrCanvasWrapperRef = useRef<HTMLDivElement>(null);

  const locationLabel = [city?.trim(), state?.trim()].filter(Boolean).join(", ");
  const hasRealRating = typeof averageRating === "number" && reviewCount > 0;

  const handleCopyLink = async () => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(profileUrl);
      } else {
        const input = document.createElement("textarea");
        input.value = profileUrl;
        input.style.position = "fixed";
        input.style.opacity = "0";
        document.body.appendChild(input);
        input.select();
        document.execCommand("copy");
        document.body.removeChild(input);
      }
      setCopied(true);
      toast.success("Vendor profile link copied to clipboard.");
      setTimeout(() => setCopied(false), 2500);
    } catch {
      toast.error("Could not copy link. Please copy the page URL from your browser.");
    }
  };

  const handleShare = async () => {
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: `${name} — HireCar Marketplace`,
          text: `View ${name}'s verified rental fleet on HireCar Marketplace.`,
          url: profileUrl,
        });
        return;
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          return;
        }
      }
    }
    await handleCopyLink();
  };

  const handleDownloadVCard = () => {
    const vcf = buildVendorVCard({
      name,
      slug,
      profileUrl,
      city,
      state,
      phone,
      email,
      website,
    });
    const blob = new Blob([vcf], { type: "text/vcard;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${slug}.vcf`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.success("Contact card (.vcf) downloaded.");
  };

  const handleDownloadQr = () => {
    const canvas = qrCanvasWrapperRef.current?.querySelector("canvas");
    if (!canvas) {
      toast.error("QR code download is unavailable in this browser.");
      return;
    }
    try {
      const dataUrl = canvas.toDataURL("image/png");
      const link = document.createElement("a");
      link.href = dataUrl;
      link.download = `${slug}-qr.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      toast.success("QR code image downloaded.");
    } catch {
      toast.error("Unable to export QR image.");
    }
  };

  return (
    <aside
      aria-label={`${name} digital visitor card`}
      data-testid="vendor-digital-card"
      className="w-full rounded-2xl border border-slate-200/90 bg-white shadow-sm overflow-hidden"
    >
      {/* Top Accent Band */}
      <div className="bg-gradient-to-br from-slate-950 via-slate-900 to-slate-800 px-5 py-5 text-white">
        <div className="flex items-center gap-3.5">
          {logoUrl && !logoErrored ? (
            <img
              src={logoUrl}
              alt={`${name} logo`}
              width={56}
              height={56}
              onError={() => setLogoErrored(true)}
              className="h-14 w-14 shrink-0 rounded-xl bg-white object-contain p-1 border border-white/20"
            />
          ) : (
            <div
              aria-hidden="true"
              className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-[#ea580c] text-lg font-black text-white shadow-sm"
            >
              {getInitials(name)}
            </div>
          )}

          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-orange-300">
              Digital Visitor Card
            </p>
            <h2 className="mt-0.5 text-base font-extrabold leading-snug text-white line-clamp-2">
              {name}
            </h2>
            {verified && (
              <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-emerald-500/20 border border-emerald-400/30 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                <BadgeCheck className="h-3 w-3" aria-hidden="true" />
                Verified Operator
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="p-5 space-y-5">
        {/* Public Location, Rating & Contact Info */}
        <div className="space-y-2.5 text-sm">
          {locationLabel && (
            <div className="flex items-center gap-2.5 text-slate-700">
              <MapPin className="h-4 w-4 text-[#ea580c] shrink-0" aria-hidden="true" />
              <span className="font-medium truncate">{locationLabel}</span>
            </div>
          )}

          {hasRealRating && (
            <div
              data-testid="digital-card-rating"
              className="flex items-center gap-2 text-slate-800"
            >
              <Star className="h-4 w-4 fill-amber-400 text-amber-400 shrink-0" aria-hidden="true" />
              <span className="font-bold">{averageRating!.toFixed(1)}</span>
              <span className="text-xs text-slate-500">
                ({reviewCount} published review{reviewCount === 1 ? "" : "s"})
              </span>
            </div>
          )}

          {phone && (
            <a
              href={`tel:${phone}`}
              className="flex items-center gap-2.5 text-slate-700 hover:text-[#ea580c] transition-colors"
            >
              <Phone className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
              <span className="font-medium truncate">{phone}</span>
            </a>
          )}

          {email && (
            <a
              href={`mailto:${email}`}
              className="flex items-center gap-2.5 text-slate-700 hover:text-[#ea580c] transition-colors"
            >
              <Mail className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
              <span className="truncate">{email}</span>
            </a>
          )}

          {website && (
            <a
              href={website}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2.5 text-slate-700 hover:text-[#ea580c] transition-colors"
            >
              <Globe className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
              <span className="truncate">{normalizeWebsiteDisplay(website)}</span>
            </a>
          )}
        </div>

        {/* Scannable QR Code inside Camera-Viewfinder Scanner Brackets */}
        <div className="flex flex-col items-center rounded-2xl border border-slate-200/80 bg-slate-50/70 px-4 py-5">
          <div
            data-testid="vendor-qr-scanner-frame"
            className="relative inline-flex items-center justify-center rounded-2xl bg-white p-4 shadow-xs"
          >
            {/* 4 Camera-Viewfinder Corner Brackets */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-1.5 left-1.5 h-5 w-5 rounded-tl-md border-t-[3px] border-l-[3px] border-[#ea580c]"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-1.5 right-1.5 h-5 w-5 rounded-tr-md border-t-[3px] border-r-[3px] border-[#ea580c]"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute bottom-1.5 left-1.5 h-5 w-5 rounded-bl-md border-b-[3px] border-l-[3px] border-[#ea580c]"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute bottom-1.5 right-1.5 h-5 w-5 rounded-br-md border-b-[3px] border-r-[3px] border-[#ea580c]"
            />

            <QRCodeSVG
              value={profileUrl}
              size={156}
              bgColor="#ffffff"
              fgColor="#0f172a"
              level="M"
              marginSize={2}
              title={`QR code for ${name} profile`}
            />

            {/* Hidden high-res Canvas for clean PNG download */}
            <div ref={qrCanvasWrapperRef} className="hidden" aria-hidden="true">
              <QRCodeCanvas
                value={profileUrl}
                size={512}
                bgColor="#ffffff"
                fgColor="#0f172a"
                level="M"
                marginSize={4}
              />
            </div>
          </div>

          <p className="mt-3 text-xs font-bold uppercase tracking-wider text-slate-700">
            Scan to save contact
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 text-center">
            Opens {name}&apos;s verified HireCar profile
          </p>
        </div>

        {/* Share / Copy / Save Contact / Download QR Actions */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleShare}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#ea580c] hover:bg-[#c2410c] px-3 py-2.5 text-xs font-bold text-white shadow-xs transition-colors cursor-pointer"
          >
            <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
            Share Profile
          </button>

          <button
            type="button"
            onClick={handleCopyLink}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-2.5 text-xs font-bold text-slate-800 transition-colors cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                Copy Link
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleDownloadVCard}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 px-3 py-2.5 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
          >
            <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
            Save (.vcf)
          </button>

          <button
            type="button"
            onClick={handleDownloadQr}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 px-3 py-2.5 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Download QR
          </button>
        </div>
      </div>
    </aside>
  );
}
