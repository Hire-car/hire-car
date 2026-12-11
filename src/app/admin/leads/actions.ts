"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/security/auth";
import {
  getLeadSharingHistory,
  shareLeadWithVendorsCore,
  type LeadShareHistoryRecord,
  type ShareLeadResult,
} from "@/lib/leads/lead-sharing";

const shareLeadActionSchema = z.object({
  leadId: z.string().uuid("Invalid lead ID"),
  recipientOrganizationIds: z
    .array(z.string().uuid("Invalid vendor ID"))
    .min(1, "Select at least one vendor")
    .max(25, "Cannot share with more than 25 vendors at once"),
  notes: z.string().trim().max(500).optional(),
});

export async function shareLeadAction(input: {
  leadId: string;
  recipientOrganizationIds: string[];
  notes?: string;
}): Promise<
  | { success: true; result: ShareLeadResult; history: LeadShareHistoryRecord[] }
  | { success: false; error: string }
> {
  const adminUser = await requireAdmin();

  const parsed = shareLeadActionSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Invalid sharing request.",
    };
  }

  try {
    const result = await shareLeadWithVendorsCore({
      leadId: parsed.data.leadId,
      recipientOrganizationIds: parsed.data.recipientOrganizationIds,
      adminUserId: adminUser.id,
      adminEmail: adminUser.email ?? null,
      notes: parsed.data.notes,
    });

    const history = await getLeadSharingHistory(parsed.data.leadId);

    revalidatePath("/admin/leads");
    revalidatePath("/vendor/leads");
    revalidatePath(`/vendor/leads/${parsed.data.leadId}`);

    return { success: true, result, history };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to share lead.",
    };
  }
}

export async function fetchLeadSharingHistoryAction(
  leadId: string,
): Promise<{ success: true; history: LeadShareHistoryRecord[] } | { success: false; error: string }> {
  await requireAdmin();

  const parsed = z.string().uuid().safeParse(leadId);
  if (!parsed.success) {
    return { success: false, error: "Invalid lead ID" };
  }

  try {
    const history = await getLeadSharingHistory(parsed.data);
    return { success: true, history };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to load sharing history.",
    };
  }
}
