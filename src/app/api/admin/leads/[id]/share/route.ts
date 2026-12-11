import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireApiAdmin } from "@/lib/security/auth";
import {
  getLeadSharingHistory,
  shareLeadWithVendorsCore,
} from "@/lib/leads/lead-sharing";

export const dynamic = "force-dynamic";

const shareLeadBodySchema = z.object({
  recipientOrganizationIds: z
    .array(z.string().uuid("Invalid vendor ID"))
    .min(1, "Select at least one recipient vendor")
    .max(25, "Cannot share with more than 25 vendors at once"),
  notes: z.string().trim().max(500).optional(),
});

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { response } = await requireApiAdmin();
  if (response) return response;

  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: "Invalid lead ID" }, { status: 400 });
  }

  try {
    const history = await getLeadSharingHistory(id);
    return NextResponse.json({ leadId: id, history });
  } catch (err) {
    console.error("[Admin Share Lead API] GET error:", err);
    return NextResponse.json(
      { error: "Failed to fetch lead sharing history" },
      { status: 500 },
    );
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { user, response } = await requireApiAdmin();
  if (response || !user) return response!;

  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: "Invalid lead ID" }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = shareLeadBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid sharing payload", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  try {
    const result = await shareLeadWithVendorsCore({
      leadId: id,
      recipientOrganizationIds: parsed.data.recipientOrganizationIds,
      adminUserId: user.id,
      adminEmail: user.email ?? null,
      notes: parsed.data.notes,
    });

    const history = await getLeadSharingHistory(id);

    try {
      revalidatePath("/admin/leads");
      revalidatePath("/vendor/leads");
      revalidatePath(`/vendor/leads/${id}`);
    } catch {
      // Non-fatal in test contexts
    }

    return NextResponse.json({ ok: true, result, history }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to share lead";
    const status = message === "Lead not found." ? 404 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
