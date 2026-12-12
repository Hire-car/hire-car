"use client";

/* eslint-disable react-hooks/error-boundaries */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BranchForm, type BranchData } from "./branch-form";
import { MapPin, Phone, Edit, Trash2, Layers } from "lucide-react";
import { deleteBranch } from "./actions";
import { VendorTransferBranchDialog } from "./transfer-branch-dialog";

export function BranchCard({
  branch,
  organizationId,
}: {
  branch: BranchData & { status: string };
  organizationId: string;
}) {
  const router = useRouter();
  const [isEditing, setIsEditing] = useState(false);
  const [isPending, startTransition] = useTransition();

  if (!branch) return null;

  const serviceSuburbs = branch.serviceSuburbs ?? [];
  const locationLine = branch.suburb
    ? `${branch.suburb}, ${branch.state}${branch.postcode ? ` ${branch.postcode}` : ""}`
    : `${branch.city || ""}${branch.state ? `, ${branch.state}` : ""}`;

  try {
    if (isEditing) {
      return (
        <div className="md:col-span-2 rounded-2xl border border-slate-200 bg-slate-50/60 p-5 sm:p-6 shadow-sm">
          <BranchForm
            organizationId={organizationId}
            branch={branch}
            showHeader
            onSuccess={() => setIsEditing(false)}
          />
        </div>
      );
    }

    return (
      <div className="rounded-xl border border-slate-200 bg-white p-5 hover:shadow-md transition-shadow group">
        <div className="flex items-start justify-between gap-4 mb-3">
          <div className="flex items-center gap-2 min-w-0">
            <MapPin className="h-5 w-5 text-[#ea580c] shrink-0" />
            <h4 className="font-bold text-slate-900 truncate">
              {branch.name || "Unnamed Branch"}
            </h4>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wider ${
                branch.status === "approved"
                  ? "bg-emerald-50 text-emerald-600 border border-emerald-100"
                  : "bg-amber-50 text-amber-600 border border-amber-100"
              }`}
            >
              {branch.status || "pending"}
            </span>
            <button
              type="button"
              onClick={() => setIsEditing(true)}
              className="p-1.5 text-slate-400 hover:text-primary hover:bg-primary/10 rounded-md transition-colors"
              title="Edit branch"
              aria-label={`Edit ${branch.name}`}
            >
              <Edit className="h-4 w-4" />
            </button>
            <VendorTransferBranchDialog
              organizationId={organizationId}
              branchId={branch.id}
              branchName={branch.name}
            />
            <button
              type="button"
              disabled={isPending}
              onClick={() => {
                if (window.confirm("Are you sure you want to delete this branch?")) {
                  startTransition(async () => {
                    try {
                      await deleteBranch(branch.id, organizationId);
                      startTransition(() => {
                        router.refresh();
                      });
                    } catch (err) {
                      alert(err instanceof Error ? err.message : "Failed to delete branch");
                    }
                  });
                }
              }}
              className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors disabled:opacity-50"
              title="Delete branch"
              aria-label={`Delete ${branch.name}`}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="space-y-2 pl-7">
          <p className="text-sm font-medium text-slate-700">{locationLine}</p>
          <p className="text-sm text-slate-500 truncate" title={branch.address || ""}>
            {branch.address || ""}
          </p>

          {serviceSuburbs.length > 0 && (
            <div className="pt-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 mb-1.5">
                <Layers className="h-3.5 w-3.5 text-[#ea580c]" />
                Service area ({serviceSuburbs.length}{" "}
                {serviceSuburbs.length === 1 ? "suburb" : "suburbs"})
              </div>
              <div className="flex flex-wrap gap-1.5">
                {serviceSuburbs.slice(0, 6).map((s) => (
                  <span
                    key={s}
                    className="rounded-md bg-slate-100 border border-slate-200/80 px-2 py-0.5 text-xs font-medium text-slate-700"
                  >
                    {s}
                  </span>
                ))}
                {serviceSuburbs.length > 6 && (
                  <span className="rounded-md bg-orange-50 border border-orange-200 px-2 py-0.5 text-xs font-semibold text-[#ea580c]">
                    +{serviceSuburbs.length - 6} more
                  </span>
                )}
              </div>
            </div>
          )}

          {(branch.phone || branch.whatsapp) && (
            <div className="flex flex-wrap gap-3 mt-3 pt-3 border-t border-slate-100">
              {branch.phone && (
                <span className="flex items-center gap-1.5 text-xs text-slate-500">
                  <Phone className="h-3 w-3" /> {branch.phone}
                </span>
              )}
              {branch.whatsapp && (
                <span className="flex items-center gap-1.5 text-xs text-slate-500">
                  <span className="text-green-500 font-bold">WA</span> {branch.whatsapp}
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    );
  } catch (err) {
    console.error("Error in BranchCard:", err);
    return (
      <div className="p-4 bg-red-50 text-red-600 rounded-xl text-sm">
        Error displaying branch
      </div>
    );
  }
}
