import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getStripe } from "@/lib/billing/stripe";
import {
  getSubscriptionPeriodFields,
  resolvePlanFromSubscription,
  SUBSCRIPTION_STATUS_MAP,
} from "@/lib/billing/webhook-helpers";
import { processCancellationQueue } from "@/lib/billing/cancellation-recovery";
import {
  cancelStripeBranchSubscriptions,
  getActiveSubscribedOrgIds,
  isSubscriptionPeriodExpired,
} from "@/lib/billing/subscription-visibility";
import { syncOrganizationVehiclesPublicVisibility } from "@/lib/billing/sync-vehicle-visibility";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Policy 1 (Non-Negotiable): ZERO grace period.
 * Expired or failed-payment subscriptions are unpublished immediately.
 */
const PAYMENT_FAILURE_GRACE_PERIOD_DAYS = 0;

function isStripeResourceMissingError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const errObj = error as { code?: string; statusCode?: number; message?: string };
  return (
    errObj.code === "resource_missing" ||
    errObj.statusCode === 404 ||
    Boolean(errObj.message?.includes("No such subscription"))
  );
}

export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = request.headers.get("authorization")?.trim();
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supabase = createAdminClient();
  const stripe = getStripe();
  const results = {
    checked: 0,
    reconciled: 0,
    unpublishedOrgs: 0,
    reactivatedOrgs: 0,
    gracePeriodDays: PAYMENT_FAILURE_GRACE_PERIOD_DAYS,
    cancellationsProcessed: 0,
    cancellationsCompleted: 0,
    cancellationsFailed: 0,
    errors: [] as string[],
  };

  try {
    // 1. Process pending failed cancellations from the queue with exponential backoff
    const queueResults = await processCancellationQueue(supabase, stripe);
    results.cancellationsProcessed = queueResults.processed;
    results.cancellationsCompleted = queueResults.completed;
    results.cancellationsFailed = queueResults.failed;

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    // 2. Query subscriptions needing strict enforcement:
    //    - period already expired (current_period_end <= now)
    //    - non-active statuses (past_due, unpaid, canceled, incomplete)
    //    - scheduled cancellations (cancel_at_period_end = true)
    const { data: staleSubscriptions, error: queryError } = await supabase
      .from("subscriptions")
      .select(
        "id, organization_id, stripe_subscription_id, payment_source, plan_code, status, current_period_end, cancel_at_period_end",
      )
      .or(
        `current_period_end.lte.${nowIso},status.in.(past_due,unpaid,canceled,incomplete),cancel_at_period_end.eq.true`,
      )
      .limit(100);

    if (queryError) {
      throw new Error(`Failed to query stale subscriptions: ${queryError.message}`);
    }

    const candidates = staleSubscriptions ?? [];
    results.checked = candidates.length;

    for (const sub of candidates) {
      const localPeriodExpired = isSubscriptionPeriodExpired(sub.current_period_end, nowMs);

      // Case A: Stripe-linked subscription -> Stripe is Single Source of Truth
      if (sub.stripe_subscription_id) {
        try {
          const stripeSub = await stripe.subscriptions.retrieve(sub.stripe_subscription_id);
          const mappedStatus = SUBSCRIPTION_STATUS_MAP[stripeSub.status] || "incomplete";
          const periodFields = getSubscriptionPeriodFields(stripeSub);
          const planInfo = resolvePlanFromSubscription(stripeSub);
          const stripePeriodExpired = isSubscriptionPeriodExpired(
            periodFields.current_period_end,
            nowMs,
          );

          // Stripe canceled or incomplete_expired -> mark canceled + unpublish immediately
          if (["canceled", "incomplete_expired"].includes(stripeSub.status)) {
            await supabase
              .from("subscriptions")
              .update({
                status: "canceled",
                stripe_subscription_id: null,
                cancel_at_period_end: false,
                canceled_at: nowIso,
                updated_at: nowIso,
              })
              .eq("id", sub.id);

            await cancelStripeBranchSubscriptions(supabase, sub.organization_id);
            await syncOrganizationVehiclesPublicVisibility(supabase, sub.organization_id, false);
            results.unpublishedOrgs++;

            await supabase.from("audit_logs").insert({
              action: "subscription_reconciled_canceled",
              resource_type: "subscription",
              resource_id: sub.organization_id,
              metadata: {
                source: "cron_reconcile_subscriptions",
                previous_stripe_subscription_id: sub.stripe_subscription_id,
                stripe_status: stripeSub.status,
              },
            });

            results.reconciled++;
            continue;
          }

          // Zero grace period: past_due / unpaid / incomplete / expired period_end -> unpublish immediately
          if (mappedStatus !== "active" || stripePeriodExpired) {
            const targetStatus =
              mappedStatus === "active" && stripePeriodExpired ? "canceled" : mappedStatus;

            await supabase
              .from("subscriptions")
              .update({
                status: targetStatus,
                ...(planInfo
                  ? { plan_code: planInfo.plan, billing_interval: planInfo.interval }
                  : {}),
                ...periodFields,
                ...(targetStatus === "canceled"
                  ? { cancel_at_period_end: false, canceled_at: nowIso }
                  : {}),
                updated_at: nowIso,
              })
              .eq("id", sub.id);

            if (targetStatus === "canceled") {
              await cancelStripeBranchSubscriptions(supabase, sub.organization_id);
            }
            await syncOrganizationVehiclesPublicVisibility(supabase, sub.organization_id, false);
            results.unpublishedOrgs++;

            await supabase.from("audit_logs").insert({
              action: "subscription_reconciled_unpublished",
              resource_type: "subscription",
              resource_id: sub.organization_id,
              metadata: {
                source: "cron_reconcile_subscriptions",
                stripe_status: stripeSub.status,
                db_status: targetStatus,
                period_expired: stripePeriodExpired,
                grace_period_days: PAYMENT_FAILURE_GRACE_PERIOD_DAYS,
              },
            });

            results.reconciled++;
            continue;
          }

          // Active & unexpired in Stripe -> sync state and ensure listings are live
          await supabase
            .from("subscriptions")
            .update({
              status: "active",
              ...(planInfo
                ? { plan_code: planInfo.plan, billing_interval: planInfo.interval }
                : {}),
              ...periodFields,
              updated_at: nowIso,
            })
            .eq("id", sub.id);

          await syncOrganizationVehiclesPublicVisibility(supabase, sub.organization_id, true);
          results.reconciled++;
          continue;
        } catch (stripeErr) {
          const msg = stripeErr instanceof Error ? stripeErr.message : String(stripeErr);

          // Fail closed if the local billing period has already elapsed (zero grace period)
          // or if Stripe confirms the subscription no longer exists.
          if (localPeriodExpired || isStripeResourceMissingError(stripeErr)) {
            await supabase
              .from("subscriptions")
              .update({
                status: "canceled",
                cancel_at_period_end: false,
                canceled_at: nowIso,
                updated_at: nowIso,
              })
              .eq("id", sub.id);

            await cancelStripeBranchSubscriptions(supabase, sub.organization_id);
            await syncOrganizationVehiclesPublicVisibility(supabase, sub.organization_id, false);
            results.unpublishedOrgs++;

            await supabase.from("audit_logs").insert({
              action: "subscription_reconciled_expired_closed",
              resource_type: "subscription",
              resource_id: sub.organization_id,
              metadata: {
                source: "cron_reconcile_subscriptions",
                stripe_subscription_id: sub.stripe_subscription_id,
                local_period_expired: localPeriodExpired,
                stripe_error: msg,
              },
            });

            results.reconciled++;
          } else {
            results.errors.push(`Sub ${sub.id} (${sub.stripe_subscription_id}): ${msg}`);
          }
          continue;
        }
      }

      // Case B: No stripe_subscription_id (expired manual or already canceled/unlinked row)
      if (localPeriodExpired || sub.status !== "active") {
        if (sub.status === "active" && localPeriodExpired) {
          await supabase
            .from("subscriptions")
            .update({
              status: "canceled",
              cancel_at_period_end: false,
              canceled_at: nowIso,
              updated_at: nowIso,
            })
            .eq("id", sub.id);
        }

        await cancelStripeBranchSubscriptions(supabase, sub.organization_id);
        await syncOrganizationVehiclesPublicVisibility(supabase, sub.organization_id, false);
        results.unpublishedOrgs++;
        results.reconciled++;
      }
    }

    // 3. Auto-reactivation sweep: if an organization has hidden vehicles (is_public = false)
    //    but now has an active, unexpired subscription, automatically republish eligible listings.
    try {
      const { data: hiddenVehicles, error: hiddenErr } = await supabase
        .from("vehicles")
        .select("organization_id")
        .eq("is_public", false)
        .eq("status", "approved")
        .eq("is_deleted", false)
        .limit(500);

      if (!hiddenErr && Array.isArray(hiddenVehicles) && hiddenVehicles.length > 0) {
        const hiddenOrgIds = Array.from(
          new Set(hiddenVehicles.map((v) => v.organization_id).filter(Boolean)),
        );
        const activeOrgIds = await getActiveSubscribedOrgIds(supabase, hiddenOrgIds, nowMs);
        if (activeOrgIds) {
          for (const orgId of hiddenOrgIds) {
            if (activeOrgIds.has(orgId)) {
              await syncOrganizationVehiclesPublicVisibility(supabase, orgId, true);
              results.reactivatedOrgs++;
            }
          }
        }
      }
    } catch {
      // Non-fatal if is_public column is not present in older schemas/mocks
    }

    return NextResponse.json({ success: true, ...results });
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : "Internal error";
    return NextResponse.json({ success: false, error: errorMsg, ...results }, { status: 500 });
  }
}
