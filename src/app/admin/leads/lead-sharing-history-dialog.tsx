"use client";

import { useEffect, useState } from "react";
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
import { History, Share2, Building2, Loader2, Calendar, MapPin, User } from "lucide-react";
import { formatAustralianDateTime } from "@/lib/date-utils";
import { fetchLeadSharingHistoryAction } from "./actions";
import type { LeadShareHistoryRecord } from "@/lib/leads/lead-sharing";
import type { AdminLeadSummary } from "./share-lead-dialog";

interface LeadSharingHistoryDialogProps {
  lead: AdminLeadSummary | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialHistory: LeadShareHistoryRecord[];
  onOpenShareModal: (lead: AdminLeadSummary) => void;
}

function shareStatusVariant(status: LeadShareHistoryRecord["status"]) {
  switch (status) {
    case "converted":
      return "success" as const;
    case "contacted":
    case "viewed":
      return "info" as const;
    case "revoked":
      return "destructive" as const;
    default:
      return "outline" as const;
  }
}

export function LeadSharingHistoryDialog({
  lead,
  open,
  onOpenChange,
  initialHistory,
  onOpenShareModal,
}: LeadSharingHistoryDialogProps) {
  const [fetched, setFetched] = useState<{
    leadId: string;
    records: LeadShareHistoryRecord[];
  } | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  // Reload live history from database whenever the modal is opened for a lead
  useEffect(() => {
    if (!open || !lead) return;
    let cancelled = false;
    const currentLeadId = lead.id;

    Promise.resolve().then(() => {
      if (cancelled) return;
      setIsLoading(true);
      fetchLeadSharingHistoryAction(currentLeadId)
        .then((res) => {
          if (!cancelled && res.success) {
            setFetched({ leadId: currentLeadId, records: res.history });
          }
        })
        .finally(() => {
          if (!cancelled) setIsLoading(false);
        });
    });

    return () => {
      cancelled = true;
    };
  }, [open, lead]);

  if (!lead) return null;

  const history =
    fetched && fetched.leadId === lead.id ? fetched.records : initialHistory;

  const shortLeadRef = lead.id.slice(0, 8).toUpperCase();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl max-h-[90vh] flex flex-col p-0 overflow-hidden bg-white">
        <DialogHeader className="px-6 pt-6 pb-4 border-b border-slate-100 shrink-0">
          <DialogTitle className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <History className="h-5 w-5 text-[#ea580c]" />
            Lead #{shortLeadRef} — Details & Sharing History
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-500">
            Created {formatAustralianDateTime(lead.created_at)} · Australian Eastern Time (Australia/Sydney)
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Original Lead Assignment vs Customer Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2 text-xs">
              <p className="font-bold text-slate-900 flex items-center gap-1.5 text-sm">
                <User className="h-4 w-4 text-slate-500" />
                Customer & Enquiry
              </p>
              <p className="font-semibold text-slate-800">{lead.customer_name}</p>
              <p className="text-slate-600">{lead.customer_email || "No email provided"}</p>
              <p className="text-slate-600">{lead.customer_phone || "No phone provided"}</p>
              {lead.pickup_city && (
                <p className="text-slate-600 flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 text-slate-400" />
                  {lead.pickup_city}
                </p>
              )}
              {lead.start_date && lead.end_date && (
                <p className="text-slate-600 flex items-center gap-1">
                  <Calendar className="h-3.5 w-3.5 text-slate-400" />
                  {lead.start_date} – {lead.end_date}
                </p>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2 text-xs">
              <p className="font-bold text-slate-900 flex items-center gap-1.5 text-sm">
                <Building2 className="h-4 w-4 text-slate-500" />
                Original Assignment
              </p>
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-800">{lead.vendor_name}</span>
                <Badge variant="outline">Primary Owner</Badge>
              </div>
              <p className="text-slate-600">Vehicle: {lead.vehicle_title}</p>
              <p className="text-slate-600">
                Original Status:{" "}
                <span className="font-semibold capitalize text-slate-800">{lead.status}</span>
              </p>
            </div>
          </div>

          {/* Lead Sharing History Table */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="!text-sm !font-bold !leading-snug text-slate-900">
                Lead Sharing History ({history.length})
              </h3>
              {isLoading && (
                <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Refreshing...
                </span>
              )}
            </div>

            {history.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 p-6 text-center text-sm text-slate-500">
                This lead has not been shared with any additional vendors yet.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="px-3.5 py-2.5 font-semibold">Vendor</th>
                      <th className="px-3.5 py-2.5 font-semibold">Vendor Contact</th>
                      <th className="px-3.5 py-2.5 font-semibold">Shared By</th>
                      <th className="px-3.5 py-2.5 font-semibold">Shared Date</th>
                      <th className="px-3.5 py-2.5 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {history.map((entry) => (
                      <tr key={entry.id} className="hover:bg-slate-50/70">
                        <td className="px-3.5 py-3 font-semibold text-slate-900">
                          <div>{entry.vendorName}</div>
                          {entry.notes && (
                            <p className="mt-0.5 text-[11px] font-normal text-slate-500">
                              Note: {entry.notes}
                            </p>
                          )}
                        </td>
                        <td className="px-3.5 py-3 text-slate-600">
                          {entry.vendorContact}
                        </td>
                        <td className="px-3.5 py-3 text-slate-700 font-medium">
                          {entry.sharedByName}
                        </td>
                        <td className="px-3.5 py-3 text-slate-600 whitespace-nowrap">
                          {formatAustralianDateTime(entry.sharedAt)}
                        </td>
                        <td className="px-3.5 py-3">
                          <Badge
                            variant={shareStatusVariant(entry.status)}
                            className="capitalize"
                          >
                            {entry.status}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        <DialogFooter className="px-6 py-4 border-t border-slate-100 bg-slate-50/50 flex items-center justify-between gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            Close
          </Button>
          <Button
            type="button"
            onClick={() => {
              onOpenChange(false);
              onOpenShareModal(lead);
            }}
            className="bg-[#ea580c] hover:bg-[#d94e07] text-white inline-flex items-center gap-1.5"
          >
            <Share2 className="h-4 w-4" />
            Share Lead
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
