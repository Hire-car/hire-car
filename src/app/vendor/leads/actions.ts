/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireUser } from "@/lib/security/auth";
import { ensureUserCanManageOrganization } from "@/lib/data/vendor";
import { z } from "zod";

const updateLeadStatusSchema = z.object({
  leadId: z.string().uuid(),
  organizationId: z.string().uuid(),
  status: z.enum(["new", "contacted", "converted", "lost"]),
  notes: z.string().max(1000).optional(),
});

export async function updateLeadStatus(formData: FormData): Promise<void> {
  const user = await requireUser();

  const parsed = updateLeadStatusSchema.safeParse({
    leadId: formData.get("leadId"),
    organizationId: formData.get("organizationId"),
    status: formData.get("status"),
    notes: formData.get("notes") || undefined,
  });

  if (!parsed.success) {
    throw new Error("Invalid input: " + parsed.error.message);
  }

  const { leadId, organizationId, status, notes } = parsed.data;

  // Verify user has permission
  await ensureUserCanManageOrganization(user.id, organizationId);

  const supabase = createAdminClient();

  // Verify lead belongs to organization or is assigned via lead_vendor_assignments
  let { data: lead } = await supabase
    .from("leads")
    .select("id, status, vendor_id, customer_email, customer_name, vehicles(title), organizations(name)")
    .eq("id", leadId)
    .eq("vendor_id", organizationId)
    .maybeSingle();

  if (!lead) {
    const [{ data: assignment }, { data: shareRecord }] = await Promise.all([
      supabase
        .from("lead_vendor_assignments")
        .select("id, status")
        .eq("lead_id", leadId)
        .eq("organization_id", organizationId)
        .maybeSingle(),
      supabase
        .from("lead_shares")
        .select("id, status")
        .eq("lead_id", leadId)
        .eq("recipient_organization_id", organizationId)
        .neq("status", "revoked")
        .maybeSingle(),
    ]);

    if (assignment || shareRecord) {
      const { data: assignedLead } = await supabase
        .from("leads")
        .select("id, status, vendor_id, customer_email, customer_name, vehicles(title), organizations(name)")
        .eq("id", leadId)
        .maybeSingle();
      lead = assignedLead;
    }
  }

  if (!lead) {
    throw new Error("Lead not found or access denied");
  }

  // Get current assignment status for this organization if it exists
  const { data: currentAssignment } = await supabase
    .from("lead_vendor_assignments")
    .select("status")
    .eq("lead_id", leadId)
    .eq("organization_id", organizationId)
    .maybeSingle();

  const oldOrgRawStatus = currentAssignment?.status;
  const oldStatus = oldOrgRawStatus
    ? (oldOrgRawStatus === "closed" ? "lost" : oldOrgRawStatus)
    : lead.status;

  // Always update this organization's isolated status in lead_vendor_assignments
  const assignmentStatus = status === "lost" ? "closed" : status;
  const { error: assignmentError } = await supabase
    .from("lead_vendor_assignments")
    .upsert(
      {
        lead_id: leadId,
        organization_id: organizationId,
        status: assignmentStatus,
      },
      { onConflict: "lead_id,organization_id" },
    );

  if (assignmentError) {
    throw new Error(`Failed to update assignment status: ${assignmentError.message}`);
  }

  // Sync isolated share status if this vendor received the lead via admin sharing
  if (lead.vendor_id !== organizationId) {
    const shareStatus = status === "lost" ? "closed" : status === "new" ? "viewed" : status;
    await supabase
      .from("lead_shares")
      .update({
        status: shareStatus,
        updated_at: new Date().toISOString(),
      })
      .eq("lead_id", leadId)
      .eq("recipient_organization_id", organizationId)
      .neq("status", "revoked");
  }

  // Only update public.leads status if this organization is the primary vendor
  if (lead.vendor_id === organizationId) {
    const { error: updateError } = await supabase
      .from("leads")
      .update({
        status,
        updated_at: new Date().toISOString(),
      })
      .eq("id", leadId);

    if (updateError) {
      throw new Error(`Failed to update lead: ${updateError.message}`);
    }
  }

  // Etiquette: Send confirmation email if newly converted
  if (oldStatus !== "converted" && status === "converted" && lead.customer_email) {
    const { sendLeadConvertedEmail } = await import("@/lib/email/ses");
    const vTitle = lead.vehicles ? (lead.vehicles as any).title : "vehicle";
    const oName = lead.organizations ? (lead.organizations as any).name : "Vendor";
    
    await sendLeadConvertedEmail({
      to: lead.customer_email,
      customerName: lead.customer_name || "there",
      vehicleTitle: vTitle,
      vendorName: oName,
      leadId: lead.id,
    }).catch(e => console.error("Failed to send conversion email", e));
  }

  // Add lead event
  await supabase.from("lead_events").insert({
    lead_id: leadId,
    actor_user_id: user.id,
    event_type: `status_changed_${status}`,
    metadata: {
      previous_status: oldStatus,
      new_status: status,
      notes: notes || null,
    },
  });

  // Add moderation note if provided
  if (notes) {
    await supabase.from("moderation_notes").insert({
      resource_type: "lead",
      resource_id: leadId,
      author_user_id: user.id,
      body: notes,
    });
  }

  // Log audit event
  await supabase.from("audit_logs").insert({
    actor_user_id: user.id,
    action: "lead_status_updated",
    resource_type: "lead",
    resource_id: leadId,
    metadata: {
      organization_id: organizationId,
      previous_status: oldStatus,
      new_status: status,
    },
  });

  revalidatePath("/vendor/leads");
  revalidatePath(`/vendor/leads/${leadId}`);
  revalidatePath("/vendor/dashboard");
}
