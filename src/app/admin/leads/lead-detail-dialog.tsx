"use client";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Building2,
  Calendar,
  Car,
  CheckCircle2,
  History,
  Mail,
  MapPin,
  MessageSquare,
  Phone,
  Share2,
  User,
} from "lucide-react";
import { formatAustralianDate, formatAustralianDateTime } from "@/lib/date-utils";
import type { LeadShareHistoryRecord } from "@/lib/leads/lead-sharing";
import type { AdminLeadSummary } from "./share-lead-dialog";

interface LeadDetailDialogProps {
  lead: AdminLeadSummary | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existingShares?: LeadShareHistoryRecord[];
  onOpenShareModal?: (lead: AdminLeadSummary) => void;
  onOpenHistoryModal?: (lead: AdminLeadSummary) => void;
}

function getDurationDays(startDate: string | null, endDate: string | null): number | null {
  if (!startDate || !endDate) return null;
  const startMs = Date.parse(startDate);
  const endMs = Date.parse(endDate);
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < startMs) return null;
  const diffDays = Math.ceil((endMs - startMs) / (1000 * 60 * 60 * 24));
  return Math.max(diffDays, 1);
}

function formatAssignmentSource(source: string): string {
  switch (source) {
    case "primary":
      return "Primary";
    case "location_match":
      return "Location Match";
    case "admin_share":
      return "Admin Share";
    default:
      return source.replaceAll("_", " ");
  }
}

export function LeadDetailDialog({
  lead,
  open,
  onOpenChange,
  existingShares = [],
  onOpenShareModal,
  onOpenHistoryModal,
}: LeadDetailDialogProps) {
  if (!lead) return null;

  const durationDays = getDurationDays(lead.start_date, lead.end_date);
  const pickupLabel = lead.pickup_city?.trim() || "Not provided";
  const returnLabel = lead.return_location?.trim()
    ? lead.return_location.trim()
    : lead.pickup_city?.trim()
      ? `Same as pickup (${lead.pickup_city.trim()})`
      : "Not provided";
  const leadSource = lead.lead_source?.trim() || "Vehicle Enquiry";
  const assignedVendors = lead.assigned_vendors ?? [];
  const activeShares = existingShares.filter((s) => s.status !== "revoked");

  const dailyRate =
    typeof lead.snapshot_price_per_day_aud === "number" && lead.snapshot_price_per_day_aud > 0
      ? lead.snapshot_price_per_day_aud
      : null;
  const offerRate =
    typeof lead.snapshot_offer_price_aud === "number" &&
    lead.snapshot_offer_price_aud > 0 &&
    dailyRate !== null &&
    lead.snapshot_offer_price_aud < dailyRate
      ? lead.snapshot_offer_price_aud
      : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="lead-detail-dialog"
        className="max-w-2xl max-h-[85vh] overflow-y-auto"
      >
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2 pr-6">
            <DialogTitle className="text-lg font-semibold text-foreground">
              {lead.customer_name || "Anonymous"}
            </DialogTitle>
            <Badge variant="outline" className="capitalize">
              {lead.status}
            </Badge>
            <Badge variant="info">{leadSource}</Badge>
          </div>
          <DialogDescription>
            Submitted {formatAustralianDateTime(lead.created_at)} · ID: {lead.id}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 py-2 text-sm">
          {/* Customer Details */}
          <section className="rounded-lg border border-border bg-muted/20 p-4 space-y-2.5">
            <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <User className="h-3.5 w-3.5" />
              Customer Contact
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <p className="text-xs text-muted-foreground">Name</p>
                <p className="font-medium text-foreground">{lead.customer_name || "Anonymous"}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Email</p>
                {lead.customer_email?.trim() ? (
                  <a
                    href={`mailto:${lead.customer_email.trim()}`}
                    className="inline-flex items-center gap-1 font-medium text-primary hover:underline break-all"
                  >
                    <Mail className="h-3.5 w-3.5 shrink-0" />
                    {lead.customer_email.trim()}
                  </a>
                ) : (
                  <p className="text-muted-foreground italic">Not provided</p>
                )}
              </div>
              <div className="sm:col-span-2">
                <p className="text-xs text-muted-foreground">Phone</p>
                <div className="flex flex-wrap items-center gap-2">
                  {lead.customer_phone?.trim() ? (
                    <a
                      href={`tel:${lead.customer_phone.trim()}`}
                      className="inline-flex items-center gap-1 font-medium text-foreground hover:underline"
                    >
                      <Phone className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                      {lead.customer_phone.trim()}
                    </a>
                  ) : (
                    <span className="text-muted-foreground italic">Not provided</span>
                  )}
                  {lead.phone_verified && (
                    <Badge variant="success" className="gap-1 text-[11px]">
                      <CheckCircle2 className="h-3 w-3" />
                      Verified
                    </Badge>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* Trip & Vehicle Details */}
          <section className="rounded-lg border border-border bg-card p-4 space-y-2.5">
            <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <Car className="h-3.5 w-3.5" />
              Trip &amp; Vehicle Details
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <p className="text-xs text-muted-foreground">Vehicle</p>
                <p className="font-medium text-foreground">{lead.vehicle_title || "N/A"}</p>
              </div>
              {dailyRate !== null && (
                <div>
                  <p className="text-xs text-muted-foreground">Quoted Daily Rate</p>
                  <p className="font-medium text-foreground tabular-nums">
                    {offerRate !== null ? (
                      <>
                        <span className="line-through text-muted-foreground mr-1.5">
                          ${dailyRate}
                        </span>
                        <span className="text-[#ea580c] font-bold">${offerRate}</span> AUD /day
                      </>
                    ) : (
                      <>${dailyRate} AUD /day</>
                    )}
                  </p>
                </div>
              )}
              <div>
                <p className="text-xs text-muted-foreground">Pickup Location</p>
                <p className="font-medium text-foreground flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  {pickupLabel}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Return / Drop-off Location</p>
                <p className="font-medium text-foreground flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  {returnLabel}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Start Date</p>
                <p className="font-medium text-foreground flex items-center gap-1">
                  <Calendar className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  {lead.start_date ? formatAustralianDate(lead.start_date) : "Not provided"}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">End Date</p>
                <p className="font-medium text-foreground flex items-center gap-1">
                  <Calendar className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  {lead.end_date ? formatAustralianDate(lead.end_date) : "Not provided"}
                  {durationDays !== null && (
                    <span className="text-xs text-muted-foreground">
                      ({durationDays} {durationDays === 1 ? "day" : "days"})
                    </span>
                  )}
                </p>
              </div>
            </div>
          </section>

          {/* Message / Notes */}
          <section className="rounded-lg border border-border bg-card p-4 space-y-1.5">
            <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <MessageSquare className="h-3.5 w-3.5" />
              Customer Message / Notes
            </h4>
            {lead.message?.trim() ? (
              <p className="whitespace-pre-wrap text-foreground leading-relaxed">
                {lead.message.trim()}
              </p>
            ) : (
              <p className="text-muted-foreground italic">No message provided.</p>
            )}
          </section>

          {/* Vendor Assignments & Sharing */}
          <section className="rounded-lg border border-border bg-card p-4 space-y-2.5">
            <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <Building2 className="h-3.5 w-3.5" />
              Assigned &amp; Shared Vendors
            </h4>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/60 bg-muted/20 px-3 py-2">
                <div>
                  <p className="text-xs text-muted-foreground">Primary Vendor</p>
                  <p className="font-medium text-foreground">{lead.vendor_name || "Unknown"}</p>
                </div>
                <Badge variant="outline">Primary</Badge>
              </div>

              {assignedVendors.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-muted-foreground">
                    Vendor Assignments ({assignedVendors.length})
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {assignedVendors.map((assignment) => (
                      <Badge
                        key={`${assignment.organizationId}-${assignment.assignmentSource}`}
                        variant="outline"
                        className="gap-1.5 py-1"
                      >
                        <span>{assignment.vendorName}</span>
                        <span className="text-muted-foreground">
                          · {formatAssignmentSource(assignment.assignmentSource)}
                        </span>
                      </Badge>
                    ))}
                  </div>
                </div>
              )}

              {activeShares.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-muted-foreground">
                    Admin Shares ({activeShares.length})
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {activeShares.map((share) => (
                      <Badge key={share.id} variant="info" className="gap-1.5 py-1">
                        <span>{share.vendorName}</span>
                        <span className="capitalize">· {share.status}</span>
                      </Badge>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>

        <DialogFooter className="flex flex-wrap justify-between gap-2 sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            {onOpenShareModal && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  onOpenChange(false);
                  onOpenShareModal(lead);
                }}
                className="gap-1.5"
              >
                <Share2 className="h-3.5 w-3.5" />
                Share Lead
              </Button>
            )}
            {onOpenHistoryModal && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  onOpenChange(false);
                  onOpenHistoryModal(lead);
                }}
                className="gap-1.5"
              >
                <History className="h-3.5 w-3.5" />
                Sharing History
              </Button>
            )}
          </div>
          <Button type="button" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
