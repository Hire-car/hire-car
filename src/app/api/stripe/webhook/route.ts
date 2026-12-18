import { NextResponse, type NextRequest } from "next/server";
import {
  claimStripeWebhookEvent,
  describeClaimError,
} from "@/lib/billing/claim-webhook-event";
import { getStripe, getStripePrice } from "@/lib/billing/stripe";
import { enqueueFailedCancellation } from "@/lib/billing/cancellation-recovery";
import { invalidateVendorMetrics } from "@/lib/data/vendor";
import { invalidateAdminVendorAndBillingCaches } from "@/lib/admin/vendor-identity";
import {
  cancelStripeBranchSubscriptions,
  isSubscriptionPeriodExpired,
} from "@/lib/billing/subscription-visibility";
import { syncOrganizationVehiclesPublicVisibility } from "@/lib/billing/sync-vehicle-visibility";
import {
  approveOrganizationIfEligible,
  getInvoiceSubscriptionId,
  getSubscriptionPeriodFields,
  resolvePlanFromSubscription,
  SUBSCRIPTION_STATUS_MAP,
  syncInvoiceRecord,
  upsertSubscriptionRecord,
} from "@/lib/billing/webhook-helpers";
import { requireEnv } from "@/lib/config";
import { createAdminClient } from "@/lib/supabase/admin";
import type { PlanCode } from "@/lib/types";
import type Stripe from "stripe";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    return await handleWebhook(request);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const stack = err instanceof Error ? err.stack?.slice(0, 500) : undefined;
    console.error("[stripe-webhook] Unhandled error:", message, stack);
    return NextResponse.json(
      { error: "Internal webhook error", detail: message },
      { status: 500 },
    );
  }
}

async function handleWebhook(request: NextRequest) {
  const signature = request.headers.get("stripe-signature");

  if (!signature) {
    return NextResponse.json({ error: "Missing Stripe signature" }, { status: 400 });
  }

  const rawBody = await request.text();
  let event: Stripe.Event;

  try {
    event = getStripe().webhooks.constructEvent(
      rawBody,
      signature,
      requireEnv("STRIPE_WEBHOOK_SECRET"),
    );
  } catch {
    return NextResponse.json(
      {
        error: "Invalid Stripe signature",
        hint: "Ensure STRIPE_WEBHOOK_SECRET matches this endpoint's signing secret and disable any old Stripe webhook destinations.",
      },
      { status: 400 },
    );
  }

  const supabase = createAdminClient();
  const claim = await claimStripeWebhookEvent(supabase, event);

  if (!claim.claimed) {
    if (claim.duplicate || claim.inProgress) {
      return NextResponse.json({ received: true, duplicate: true });
    }

    const detail = describeClaimError(claim.code, claim.error);
    console.error(`Failed to claim webhook event ${event.id}:`, detail, claim.code);
    return NextResponse.json(
      {
        error: "Webhook processing could not be started",
        eventId: event.id,
        detail,
        code: claim.code,
      },
      { status: 500 },
    );
  }

  try {
    await processStripeEvent(event, supabase);

    const { error: subscriptionEventError } = await supabase.from("subscription_events").insert({
      stripe_event_id: event.id,
      event_type: event.type,
      payload: JSON.parse(JSON.stringify(event)),
    });

    if (subscriptionEventError) {
      throw new Error(`Failed to record subscription event: ${subscriptionEventError.message}`);
    }

    const { error: processedError } = await supabase
      .from("stripe_webhook_events")
      .update({
        processing_status: "processed",
        processed_at: new Date().toISOString(),
        last_error: null,
      })
      .eq("id", event.id);

    if (processedError) {
      throw new Error(`Failed to mark webhook processed: ${processedError.message}`);
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : "Unknown error";

    await supabase
      .from("stripe_webhook_events")
      .update({
        processing_status: "failed",
        last_error: errorMessage,
      })
      .eq("id", event.id);

    await supabase.from("security_events").insert({
      event_type: "webhook_processing_failed",
      metadata: {
        stripe_event_id: event.id,
        event_type: event.type,
        error: errorMessage,
      },
    });

    console.error(`Webhook processing failed for ${event.id}:`, errorMessage);

    return NextResponse.json(
      { error: "Webhook processing failed", eventId: event.id, detail: errorMessage },
      { status: 500 },
    );
  }

  return NextResponse.json({ received: true });
}

async function processStripeEvent(
  event: Stripe.Event,
  supabase: ReturnType<typeof createAdminClient>,
) {
  await supabase.from("audit_logs").insert({
    action: "webhook_processing_started",
    resource_type: "stripe_event",
    metadata: {
      stripe_event_id: event.id,
      event_type: event.type,
      created_at: new Date().toISOString(),
    },
  });

  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object as Stripe.Checkout.Session;
      const organizationId = session.client_reference_id;
      const plan = session.metadata?.plan as PlanCode | undefined;
      const interval = (session.metadata?.interval || "monthly") as "monthly" | "annual";
      const customerId =
        typeof session.customer === "string" ? session.customer : session.customer?.id ?? null;
      const subscriptionId =
        typeof session.subscription === "string"
          ? session.subscription
          : session.subscription?.id ?? null;

      if (!organizationId || !plan || !subscriptionId) {
        const missing = [
          !organizationId && "organization_id",
          !plan && "plan",
          !subscriptionId && "subscription",
        ].filter(Boolean);
        throw new Error(
          `Missing required data in checkout.session.completed: ${missing.join(", ")}`,
        );
      }

      // Check current subscription state to protect against out-of-order stale events
      const { data: existingSub } = await supabase
        .from("subscriptions")
        .select("id, updated_at, status, stripe_subscription_id, plan_code")
        .eq("organization_id", organizationId)
        .maybeSingle();

      if (
        existingSub?.updated_at &&
        event.created * 1000 < new Date(existingSub.updated_at).getTime() - 5000
      ) {
        console.warn(
          `[stripe-webhook] Skipping stale checkout.session.completed event ${event.id} for organization ${organizationId}`,
        );
        break;
      }

      // All plans are strictly paid plans. "no_payment_required" is explicitly rejected to prevent zero-value bypass.
      const isPaidSettled = session.payment_status === "paid";

      // Authoritatively retrieve subscription from Stripe to obtain accurate billing period dates and status.
      // Never activate if authoritative retrieval fails; fail closed and allow webhook retry.
      let stripeSubscription: Stripe.Subscription;
      if (session.subscription && typeof session.subscription === "object") {
        stripeSubscription = session.subscription as Stripe.Subscription;
      } else {
        try {
          stripeSubscription = await getStripe().subscriptions.retrieve(subscriptionId);
        } catch (subErr) {
          const errMsg = subErr instanceof Error ? subErr.message : String(subErr);
          console.error(
            `[stripe-webhook] Failed to retrieve subscription ${subscriptionId} in checkout.session.completed: ${errMsg}`,
          );
          throw new Error(
            `Stripe subscription retrieval failed for ${subscriptionId}: ${errMsg}`,
          );
        }
      }

      if (!stripeSubscription) {
        throw new Error(
          `Stripe subscription ${subscriptionId} could not be retrieved in checkout.session.completed`,
        );
      }

      const isStripeSubActive = stripeSubscription.status === "active";
      const periodFields = getSubscriptionPeriodFields(stripeSubscription);

      // Authoritative billing periods only: never invent arbitrary 30-day or 365-day fallback dates.
      // If payment is settled and stripe subscription is active, fail closed if period end is missing.
      if (isPaidSettled && isStripeSubActive && !periodFields.current_period_end) {
        throw new Error(
          `Authoritative billing period end is missing from Stripe subscription ${subscriptionId}`,
        );
      }

      // Never use isPaidSettled alone as a substitute for verifying the Stripe subscription
      const sessionStatus = isPaidSettled && isStripeSubActive ? "active" : "incomplete";

      // Multiple active subscription guard:
      // If organization ALREADY has an active primary subscription with a DIFFERENT Stripe ID:
      const hasActivePrimary =
        Boolean(existingSub?.stripe_subscription_id) &&
        existingSub?.stripe_subscription_id !== subscriptionId &&
        existingSub?.status === "active";

      if (hasActivePrimary && existingSub?.stripe_subscription_id) {
        const currentPrimarySubId = existingSub.stripe_subscription_id;
        // Verify whether this checkout was authorized to replace the existing active subscription
        const authorizedOldSubId = session.metadata?.existing_stripe_subscription_id;
        const isAuthorizedReplacement =
          Boolean(authorizedOldSubId) && authorizedOldSubId === currentPrimarySubId;

        if (!isAuthorizedReplacement) {
          // Unintended secondary or unauthorized duplicate checkout completed:
          // Protect the active primary subscription from being overwritten!
          console.warn(
            `[stripe-webhook] Unauthorized secondary checkout ${subscriptionId} for organization ${organizationId}. Primary subscription ${currentPrimarySubId} is active. Canceling secondary subscription in Stripe to prevent duplicate billing.`,
          );

          try {
            await getStripe().subscriptions.cancel(subscriptionId, { prorate: true });
          } catch (cancelErr) {
            console.error(
              `[stripe-webhook] Failed to cancel unauthorized secondary subscription ${subscriptionId}:`,
              cancelErr,
            );
            await enqueueFailedCancellation(supabase, {
              organizationId,
              stripeSubscriptionId: subscriptionId,
              reason: "unauthorized_secondary",
              error: cancelErr,
            });
          }

          await supabase.from("audit_logs").insert({
            action: "duplicate_checkout_canceled",
            resource_type: "subscription",
            resource_id: organizationId,
            metadata: {
              rejected_subscription_id: subscriptionId,
              preserved_subscription_id: currentPrimarySubId,
              reason: "unauthorized_secondary_checkout",
            },
          });
          break;
        }

        // It is an authorized replacement!
        // 1. Confirm and upsert replacement subscription FIRST with authoritative period dates
        await upsertSubscriptionRecord(supabase, {
          organizationId,
          plan,
          interval,
          stripeCustomerId: customerId,
          stripeSubscriptionId: subscriptionId,
          status: sessionStatus,
          periodFields,
          eventCreated: event.created,
          isReplacement: true,
        });

        if (isPaidSettled && isStripeSubActive) {
          await approveOrganizationIfEligible(supabase, organizationId);
          await syncOrganizationVehiclesPublicVisibility(supabase, organizationId, true);
        }

        // 2. Only AFTER replacement subscription is confirmed, safely cancel superseded subscription in Stripe
        const supersededSubId = currentPrimarySubId;
        try {
          await getStripe().subscriptions.cancel(supersededSubId, { prorate: true });
          await supabase.from("audit_logs").insert({
            action: "superseded_subscription_canceled",
            resource_type: "subscription",
            resource_id: organizationId,
            metadata: {
              superseded_subscription_id: supersededSubId,
              replacement_subscription_id: subscriptionId,
            },
          });
        } catch (supersededCancelErr) {
          console.error(
            `[stripe-webhook] Failed to cancel superseded subscription ${supersededSubId}:`,
            supersededCancelErr,
          );
          await enqueueFailedCancellation(supabase, {
            organizationId,
            stripeSubscriptionId: supersededSubId,
            reason: "superseded_replacement",
            error: supersededCancelErr,
          });
        }

        await supabase.from("audit_logs").insert({
          action: isPaidSettled && isStripeSubActive ? "subscription_activated" : "subscription_checkout_unpaid",
          resource_type: "subscription",
          resource_id: organizationId,
          metadata: {
            plan,
            stripe_subscription_id: subscriptionId,
            replaced_subscription_id: supersededSubId,
            payment_status: session.payment_status,
          },
        });
        break;
      }

      await upsertSubscriptionRecord(supabase, {
        organizationId,
        plan,
        interval,
        stripeCustomerId: customerId,
        stripeSubscriptionId: subscriptionId,
        status: sessionStatus,
        periodFields,
        eventCreated: event.created,
        isReplacement: true,
      });

      if (isPaidSettled && isStripeSubActive) {
        await approveOrganizationIfEligible(supabase, organizationId);
        await syncOrganizationVehiclesPublicVisibility(supabase, organizationId, true);

        await supabase.from("audit_logs").insert({
          action: "subscription_activated",
          resource_type: "subscription",
          resource_id: organizationId,
          metadata: { plan, stripe_subscription_id: subscriptionId },
        });
      } else {
        await supabase.from("audit_logs").insert({
          action: "subscription_checkout_unpaid",
          resource_type: "subscription",
          resource_id: organizationId,
          metadata: {
            plan,
            stripe_subscription_id: subscriptionId,
            payment_status: session.payment_status,
          },
        });
      }
      break;
    }

    case "checkout.session.async_payment_succeeded": {
      const session = event.data.object as Stripe.Checkout.Session;
      const organizationId =
        session.client_reference_id ?? session.metadata?.organization_id ?? null;
      const subscriptionId =
        typeof session.subscription === "string"
          ? session.subscription
          : session.subscription?.id ?? null;
      const customerId =
        typeof session.customer === "string" ? session.customer : session.customer?.id ?? null;

      // 1. Require complete customer and subscription association:
      // Require non-null customerId, subscriptionId, and organizationId
      if (!organizationId || !subscriptionId || !customerId) {
        console.warn(
          `[stripe-webhook] Missing required identifiers in async_payment_succeeded ${event.id}: org=${organizationId}, sub=${subscriptionId}, customer=${customerId}`,
        );
        if (organizationId) {
          await supabase.from("security_events").insert({
            event_type: "async_payment_rejected_missing_identifiers",
            metadata: {
              organization_id: organizationId,
              subscription_id: subscriptionId,
              customer_id: customerId,
              event_id: event.id,
            },
          });
        }
        break;
      }

      // 2. Verify session payment_status is genuinely settled ("paid")
      if (session.payment_status !== "paid") {
        console.warn(
          `[stripe-webhook] async_payment_succeeded ${event.id} received but payment_status is '${session.payment_status}'. Skipping activation.`,
        );
        break;
      }

      // 3. Query stored subscription by organization_id to verify relationship
      const { data: existingSub } = await supabase
        .from("subscriptions")
        .select("id, organization_id, stripe_subscription_id, stripe_customer_id, updated_at, status, plan_code")
        .eq("organization_id", organizationId)
        .maybeSingle();

      if (!existingSub) {
        console.warn(
          `[stripe-webhook] No subscription found for organization ${organizationId} in async_payment_succeeded ${event.id}`,
        );
        break;
      }

      // 4. Require organization association match
      if (existingSub.organization_id !== organizationId) {
        console.warn(
          `[stripe-webhook] Organization association mismatch in async_payment_succeeded: stored ${existingSub.organization_id}, session ${organizationId}. Skipping.`,
        );
        await supabase.from("security_events").insert({
          event_type: "async_payment_rejected_organization_mismatch",
          metadata: {
            expected_organization_id: existingSub.organization_id,
            actual_organization_id: organizationId,
            event_id: event.id,
          },
        });
        break;
      }

      // 5. Require a non-null stored Stripe subscription ID and match
      if (!existingSub.stripe_subscription_id) {
        console.warn(
          `[stripe-webhook] Missing stored stripe_subscription_id for organization ${organizationId} in async_payment_succeeded ${event.id}. Skipping.`,
        );
        await supabase.from("security_events").insert({
          event_type: "async_payment_rejected_missing_stored_subscription",
          metadata: {
            organization_id: organizationId,
            session_subscription_id: subscriptionId,
            event_id: event.id,
          },
        });
        break;
      }

      if (existingSub.stripe_subscription_id !== subscriptionId) {
        console.warn(
          `[stripe-webhook] Mismatched subscription ID in async_payment_succeeded: stored ${existingSub.stripe_subscription_id}, session ${subscriptionId}. Skipping.`,
        );
        await supabase.from("security_events").insert({
          event_type: "async_payment_rejected_subscription_mismatch",
          metadata: {
            expected_subscription_id: existingSub.stripe_subscription_id,
            actual_subscription_id: subscriptionId,
            event_id: event.id,
          },
        });
        break;
      }

      // 6. Require a non-null stored customer ID and match
      if (!existingSub.stripe_customer_id) {
        console.warn(
          `[stripe-webhook] Missing stored stripe_customer_id for organization ${organizationId} in async_payment_succeeded ${event.id}. Skipping.`,
        );
        await supabase.from("security_events").insert({
          event_type: "async_payment_rejected_missing_stored_customer",
          metadata: {
            organization_id: organizationId,
            session_customer_id: customerId,
            event_id: event.id,
          },
        });
        break;
      }

      if (existingSub.stripe_customer_id !== customerId) {
        console.warn(
          `[stripe-webhook] Mismatched customer ID in async_payment_succeeded: stored ${existingSub.stripe_customer_id}, session ${customerId}. Skipping.`,
        );
        await supabase.from("security_events").insert({
          event_type: "async_payment_rejected_customer_mismatch",
          metadata: {
            expected_customer_id: existingSub.stripe_customer_id,
            actual_customer_id: customerId,
            event_id: event.id,
          },
        });
        break;
      }

      // 7. Stale event guard: Reject if event is older than local record's updated_at (with 5s buffer)
      if (
        existingSub.updated_at &&
        event.created * 1000 < new Date(existingSub.updated_at).getTime() - 5000
      ) {
        console.warn(
          `[stripe-webhook] Stale async_payment_succeeded event ${event.id} for org ${organizationId}. Skipping.`,
        );
        break;
      }

      // 8. Authoritatively retrieve subscription from Stripe to verify status, price, and period
      let stripeSubscription: Stripe.Subscription;
      try {
        stripeSubscription = await getStripe().subscriptions.retrieve(subscriptionId);
      } catch (subErr) {
        const errMsg = subErr instanceof Error ? subErr.message : String(subErr);
        console.error(
          `[stripe-webhook] Failed to retrieve subscription ${subscriptionId} from Stripe in async_payment_succeeded: ${errMsg}`,
        );
        throw new Error(
          `Stripe subscription retrieval failed in async_payment_succeeded for ${subscriptionId}: ${errMsg}`,
        );
      }

      // 9. Verify retrieved Stripe subscription status is active
      if (stripeSubscription.status !== "active") {
        console.warn(
          `[stripe-webhook] Retrieved subscription ${subscriptionId} status is '${stripeSubscription.status}', not 'active'. Skipping activation.`,
        );
        break;
      }

      // 10. Verify Price ID matches the selected paid plan
      const planInfo = resolvePlanFromSubscription(stripeSubscription);
      if (!planInfo) {
        console.warn(
          `[stripe-webhook] Could not resolve plan from subscription ${subscriptionId}. Skipping.`,
        );
        break;
      }

      try {
        const expectedPriceId = getStripePrice(planInfo.plan, planInfo.interval);
        const actualPriceId = stripeSubscription.items?.data?.[0]?.price?.id;
        if (actualPriceId !== expectedPriceId) {
          console.warn(
            `[stripe-webhook] Price ID mismatch in async_payment_succeeded: expected ${expectedPriceId}, got ${actualPriceId}. Skipping.`,
          );
          await supabase.from("security_events").insert({
            event_type: "async_payment_rejected_price_mismatch",
            metadata: {
              expected_price_id: expectedPriceId,
              actual_price_id: actualPriceId,
              event_id: event.id,
            },
          });
          break;
        }
      } catch (priceErr) {
        console.warn(
          `[stripe-webhook] Failed to verify price ID in async_payment_succeeded:`,
          priceErr,
        );
        break;
      }

      // 11. Retrieve authoritative period dates - NO synthetic fallback dates
      const periodFields = getSubscriptionPeriodFields(stripeSubscription);
      if (!periodFields.current_period_end) {
        throw new Error(
          `Authoritative billing period end is missing from Stripe subscription ${subscriptionId} in async_payment_succeeded`,
        );
      }

      // 12. Idempotent conditional update
      await supabase
        .from("subscriptions")
        .update({
          status: "active",
          plan_code: planInfo.plan,
          billing_interval: planInfo.interval,
          stripe_customer_id: customerId,
          stripe_subscription_id: subscriptionId,
          ...periodFields,
          updated_at: new Date().toISOString(),
        })
        .eq("organization_id", organizationId)
        .eq("stripe_subscription_id", subscriptionId);

      await approveOrganizationIfEligible(supabase, organizationId);
      await syncOrganizationVehiclesPublicVisibility(supabase, organizationId, true);

      await supabase.from("audit_logs").insert({
        action: "subscription_async_payment_succeeded",
        resource_type: "subscription",
        resource_id: organizationId,
        metadata: {
          stripe_subscription_id: subscriptionId,
          session_id: session.id,
          plan: planInfo.plan,
          interval: planInfo.interval,
        },
      });
      break;
    }

    case "checkout.session.async_payment_failed": {
      const session = event.data.object as Stripe.Checkout.Session;
      const organizationId =
        session.client_reference_id ?? session.metadata?.organization_id ?? null;
      const subscriptionId =
        typeof session.subscription === "string"
          ? session.subscription
          : session.subscription?.id ?? null;

      if (!organizationId || !subscriptionId) {
        break;
      }

      const { data: existingSub } = await supabase
        .from("subscriptions")
        .select("id, updated_at, status, stripe_subscription_id")
        .eq("organization_id", organizationId)
        .maybeSingle();

      if (!existingSub) {
        break;
      }

      // 1. Stale event guard: Reject if event is older than local record's updated_at (with 5s buffer)
      // Protects against downgrading a newer payment or newer subscription state
      if (
        existingSub.updated_at &&
        event.created * 1000 < new Date(existingSub.updated_at).getTime() - 5000
      ) {
        console.warn(
          `[stripe-webhook] Skipping stale async_payment_failed event ${event.id} for org ${organizationId}. Preserving newer payment state.`,
        );
        break;
      }

      // 2. Guard: Do not downgrade if existing subscription has a DIFFERENT subscription ID
      if (
        existingSub.stripe_subscription_id &&
        existingSub.stripe_subscription_id !== subscriptionId
      ) {
        console.warn(
          `[stripe-webhook] Rejecting async_payment_failed for superseded/mismatched subscription ${subscriptionId} (stored is ${existingSub.stripe_subscription_id}).`,
        );
        break;
      }

      // 3. Guard: If existing subscription is active, authoritatively verify with Stripe before downgrading
      if (existingSub.status === "active") {
        try {
          const authoritativeSub = await getStripe().subscriptions.retrieve(subscriptionId);
          if (authoritativeSub.status === "active") {
            console.warn(
              `[stripe-webhook] Ignoring async_payment_failed because Stripe subscription ${subscriptionId} is currently active.`,
            );
            break;
          }
        } catch (retrieveErr) {
          // NEVER downgrade an active subscription if Stripe verification fails (e.g. temporary Stripe outage/unavailability)
          console.warn(
            `[stripe-webhook] Stripe subscription retrieval failed during async_payment_failed for active subscription ${subscriptionId}. Protecting active subscription from downgrade:`,
            retrieveErr,
          );
          break;
        }
      }

      // 4. Safe conditional DB update: only downgrade matching organization AND matching stripe_subscription_id
      await supabase
        .from("subscriptions")
        .update({
          status: "incomplete",
          updated_at: new Date().toISOString(),
        })
        .eq("organization_id", organizationId)
        .eq("stripe_subscription_id", subscriptionId);

      await syncOrganizationVehiclesPublicVisibility(supabase, organizationId, false);

      await supabase.from("audit_logs").insert({
        action: "subscription_async_payment_failed",
        resource_type: "subscription",
        resource_id: organizationId,
        metadata: {
          stripe_subscription_id: subscriptionId,
          session_id: session.id,
        },
      });
      break;
    }

    case "invoice.paid":
    case "invoice.payment_succeeded":
    case "invoice.finalized": {
      const invoice = event.data.object as Stripe.Invoice;
      const subscriptionId = getInvoiceSubscriptionId(invoice);

      if (subscriptionId) {
        const { data: subscription } = await supabase
          .from("subscriptions")
          .select("organization_id, updated_at")
          .eq("stripe_subscription_id", subscriptionId)
          .maybeSingle();

        if (
          subscription?.updated_at &&
          event.created * 1000 < new Date(subscription.updated_at).getTime() - 5000
        ) {
          console.warn(
            `[stripe-webhook] Skipping stale invoice event ${event.id} for subscription ${subscriptionId}`,
          );
        } else if (subscription && (event.type !== "invoice.finalized" || invoice.status === "paid")) {
          const invoiceUpdate: Record<string, unknown> = {
            status: "active",
            current_period_end: new Date(invoice.period_end * 1000).toISOString(),
            updated_at: new Date().toISOString(),
          };
          if (typeof invoice.period_start === "number" && Number.isFinite(invoice.period_start) && invoice.period_start > 0) {
            invoiceUpdate.current_period_start = new Date(invoice.period_start * 1000).toISOString();
          }
          await supabase
            .from("subscriptions")
            .update(invoiceUpdate)
            .eq("stripe_subscription_id", subscriptionId);
          await syncOrganizationVehiclesPublicVisibility(supabase, subscription.organization_id, true);
        }
      }

      if (invoice.status === "paid" || event.type !== "invoice.finalized") {
        try {
          await syncInvoiceRecord(supabase, invoice);
        } catch (invoiceError) {
          console.error(
            `[stripe-webhook] Invoice sync failed for ${invoice.id}:`,
            invoiceError instanceof Error ? invoiceError.message : invoiceError,
          );
        }
      }
      break;
    }

    case "invoice.payment_failed": {
      const invoice = event.data.object as Stripe.Invoice;
      const subscriptionId = getInvoiceSubscriptionId(invoice);

      if (subscriptionId) {
        const { data: subscription } = await supabase
          .from("subscriptions")
          .select("organization_id, updated_at")
          .eq("stripe_subscription_id", subscriptionId)
          .maybeSingle();

        // Stale event guard: do not overwrite newer subscription state with older payment failure
        if (
          subscription?.updated_at &&
          event.created * 1000 < new Date(subscription.updated_at).getTime() - 5000
        ) {
          console.warn(
            `[stripe-webhook] Skipping stale payment_failed event ${event.id} for subscription ${subscriptionId}`,
          );
          break;
        }

        if (subscription) {
          await supabase
            .from("subscriptions")
            .update({
              status: "past_due",
              updated_at: new Date().toISOString(),
            })
            .eq("stripe_subscription_id", subscriptionId);
          // Policy 1: Immediate auto-unpublish on payment failure (zero grace period; never delete vehicles)
          await syncOrganizationVehiclesPublicVisibility(supabase, subscription.organization_id, false);
        }
      }
      break;
    }

    case "customer.subscription.created":
    case "customer.subscription.updated": {
      const subscription = event.data.object as Stripe.Subscription;
      const subscriptionId = subscription.id;
      const mappedStatus = SUBSCRIPTION_STATUS_MAP[subscription.status] || "incomplete";
      const periodFields = getSubscriptionPeriodFields(subscription);
      const planInfo = resolvePlanFromSubscription(subscription);
      const organizationId = subscription.metadata?.organization_id;
      const customerId =
        typeof subscription.customer === "string"
          ? subscription.customer
          : subscription.customer?.id ?? null;

      if (event.type === "customer.subscription.created" && organizationId && planInfo) {
        await upsertSubscriptionRecord(supabase, {
          organizationId,
          plan: planInfo.plan,
          interval: planInfo.interval,
          stripeCustomerId: customerId,
          stripeSubscriptionId: subscriptionId,
          status: mappedStatus,
          periodFields,
          eventCreated: event.created,
          isReplacement: false,
        });

        if (mappedStatus === "active") {
          if (!periodFields.current_period_end) {
            throw new Error(
              `Authoritative billing period end is missing from Stripe subscription ${subscriptionId}`,
            );
          }
          await approveOrganizationIfEligible(supabase, organizationId);
          await syncOrganizationVehiclesPublicVisibility(
            supabase,
            organizationId,
            !isSubscriptionPeriodExpired(periodFields.current_period_end),
          );
        } else {
          await syncOrganizationVehiclesPublicVisibility(supabase, organizationId, false);
        }
      } else {
        const { data: currentSub } = await supabase
          .from("subscriptions")
          .select("organization_id, updated_at, status")
          .eq("stripe_subscription_id", subscriptionId)
          .maybeSingle();

        // Stale event guard: prevent out-of-order webhook delivery from overwriting newer state
        if (
          currentSub?.updated_at &&
          event.created * 1000 < new Date(currentSub.updated_at).getTime() - 5000
        ) {
          console.warn(
            `[stripe-webhook] Stale out-of-order event ${event.id} received for subscription ${subscriptionId}. Attempting authoritative retrieval from Stripe...`,
          );
          try {
            const authoritativeSub = await getStripe().subscriptions.retrieve(subscriptionId);
            const authStatus = SUBSCRIPTION_STATUS_MAP[authoritativeSub.status] || "incomplete";
            const authPlan = resolvePlanFromSubscription(authoritativeSub);
            const authPeriods = getSubscriptionPeriodFields(authoritativeSub);

            await supabase
              .from("subscriptions")
              .update({
                status: authStatus,
                ...(authPlan ? { plan_code: authPlan.plan, billing_interval: authPlan.interval } : {}),
                ...authPeriods,
                updated_at: new Date().toISOString(),
              })
              .eq("stripe_subscription_id", subscriptionId);

            if (currentSub?.organization_id) {
              const authIsLive =
                authStatus === "active" && !isSubscriptionPeriodExpired(authPeriods.current_period_end);
              if (authStatus === "canceled") {
                await cancelStripeBranchSubscriptions(supabase, currentSub.organization_id);
              }
              await syncOrganizationVehiclesPublicVisibility(
                supabase,
                currentSub.organization_id,
                authIsLive,
              );
            }

            console.info(
              `[stripe-webhook] Synchronized subscription ${subscriptionId} with authoritative Stripe state.`,
            );
          } catch (authErr) {
            console.warn(
              `[stripe-webhook] Could not retrieve authoritative subscription ${subscriptionId} from Stripe (${authErr instanceof Error ? authErr.message : authErr}). Skipping stale payload.`,
            );
          }
          break;
        }

        const { data: updatedSub } = await supabase
          .from("subscriptions")
          .update({
            status: mappedStatus,
            ...(planInfo ? { plan_code: planInfo.plan, billing_interval: planInfo.interval } : {}),
            ...periodFields,
            updated_at: new Date().toISOString(),
          })
          .eq("stripe_subscription_id", subscriptionId)
          .select("organization_id")
          .maybeSingle();

        if (updatedSub) {
          if (mappedStatus === "canceled") {
            // Mark subscription canceled; NEVER grant active entitlement without payment
            await supabase
              .from("subscriptions")
              .update({
                status: "canceled",
                stripe_subscription_id: null,
                cancel_at_period_end: false,
                canceled_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              })
              .eq("stripe_subscription_id", subscriptionId);

            await cancelStripeBranchSubscriptions(supabase, updatedSub.organization_id);
            await syncOrganizationVehiclesPublicVisibility(supabase, updatedSub.organization_id, false);

            await supabase.from("audit_logs").insert({
              action: "subscription_canceled",
              resource_type: "subscription",
              resource_id: updatedSub.organization_id,
              metadata: { reason: "stripe_subscription_updated_canceled" },
            });
          } else if (mappedStatus === "active") {
            const { data: org } = await supabase
              .from("organizations")
              .select("status")
              .eq("id", updatedSub.organization_id)
              .single();
            const { count: fraudCount } = await supabase
              .from("fraud_flags")
              .select("id", { count: "exact", head: true })
              .eq("resource_id", updatedSub.organization_id)
              .eq("status", "open");

            if (org?.status === "suspended" && fraudCount === 0) {
              await supabase
                .from("organizations")
                .update({ status: "approved", suspended_at: null })
                .eq("id", updatedSub.organization_id);
            }
            const isPeriodLive = !isSubscriptionPeriodExpired(periodFields.current_period_end);
            await syncOrganizationVehiclesPublicVisibility(
              supabase,
              updatedSub.organization_id,
              isPeriodLive,
            );
          } else {
            // past_due, unpaid, incomplete -> immediately unpublish listings (zero grace period)
            await syncOrganizationVehiclesPublicVisibility(supabase, updatedSub.organization_id, false);
          }
        } else if (organizationId && planInfo) {
          // Fallback when subscription row not found by stripe_subscription_id (e.g. out-of-order customer.subscription.updated before created).
          // Serialized upsertSubscriptionRecord handles stale checks, concurrency, and secondary subscription rejection.
          await upsertSubscriptionRecord(supabase, {
            organizationId,
            plan: planInfo.plan,
            interval: planInfo.interval,
            stripeCustomerId: customerId,
            stripeSubscriptionId: subscriptionId,
            status: mappedStatus,
            periodFields,
            eventCreated: event.created,
            isReplacement: false,
          });

          if (mappedStatus === "active") {
            await approveOrganizationIfEligible(supabase, organizationId);
            await syncOrganizationVehiclesPublicVisibility(
              supabase,
              organizationId,
              !isSubscriptionPeriodExpired(periodFields.current_period_end),
            );
          } else {
            if (mappedStatus === "canceled") {
              await cancelStripeBranchSubscriptions(supabase, organizationId);
            }
            await syncOrganizationVehiclesPublicVisibility(supabase, organizationId, false);
          }
        }
      }
      break;
    }

    case "customer.subscription.deleted": {
      const subscription = event.data.object as Stripe.Subscription;
      const subscriptionId = subscription.id;

      // 1. Verify subscription matching stripe_subscription_id exists and check for stale event
      const { data: targetSub } = await supabase
        .from("subscriptions")
        .select("organization_id, updated_at, stripe_subscription_id, version")
        .eq("stripe_subscription_id", subscriptionId)
        .maybeSingle();

      // If no subscription matches this stripe_subscription_id, it is already deleted or superseded.
      // Do NOT revert the active subscription to Starter!
      if (!targetSub) {
        console.warn(
          `[stripe-webhook] Skipping deletion event ${event.id}: No local subscription matches stripe_subscription_id ${subscriptionId}`,
        );
        break;
      }

      // Stale event guard: do not revert if a newer event already updated this subscription
      if (
        targetSub.updated_at &&
        event.created * 1000 < new Date(targetSub.updated_at).getTime() - 5000
      ) {
        console.warn(
          `[stripe-webhook] Skipping stale customer.subscription.deleted event ${event.id} for subscription ${subscriptionId}`,
        );
        break;
      }

      // 2. Database-level atomic concurrency protection:
      // First attempt atomic RPC using PostgreSQL row-level lock (SELECT FOR UPDATE)
      let revertedSuccessfully = false;
      try {
        const { data: rpcSuccess, error: rpcErr } = await supabase.rpc(
          "atomic_subscription_revert_to_starter",
          {
            p_organization_id: targetSub.organization_id,
            p_stripe_subscription_id: subscriptionId,
            p_expected_version: targetSub.version ?? null,
          },
        );
        if (!rpcErr && rpcSuccess === true) {
          revertedSuccessfully = true;
        }
      } catch {
        // RPC not deployed in this environment yet; fall through to atomic conditional update
      }

      // Fallback: Database-level atomic conditional update with version or exact updated_at OCC
      if (!revertedSuccessfully) {
        const updateQuery = supabase
          .from("subscriptions")
          .update({
            status: "canceled",
            stripe_subscription_id: null,
            cancel_at_period_end: false,
            canceled_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq("stripe_subscription_id", subscriptionId)
          .eq("organization_id", targetSub.organization_id);

        if (typeof targetSub.version === "number") {
          updateQuery.eq("version", targetSub.version);
        } else {
          updateQuery.eq("updated_at", targetSub.updated_at);
        }

        const { data: deletedSub } = await updateQuery
          .select("organization_id")
          .maybeSingle();

        if (deletedSub) {
          revertedSuccessfully = true;
        }
      }

      if (!revertedSuccessfully) {
        console.warn(
          `[stripe-webhook] Concurrent write or state change detected for subscription ${subscriptionId}. Preserving newer committed state.`,
        );
        break;
      }

      await cancelStripeBranchSubscriptions(supabase, targetSub.organization_id);
      await syncOrganizationVehiclesPublicVisibility(supabase, targetSub.organization_id, false);
      invalidateVendorMetrics(targetSub.organization_id);
      invalidateAdminVendorAndBillingCaches(targetSub.organization_id);

      // Subscription is canceled; vehicles are unpublished (is_public = false) without deleting data.
      await supabase.from("audit_logs").insert({
        action: "subscription_canceled",
        resource_type: "subscription",
        resource_id: targetSub.organization_id,
        metadata: {
          reason: "stripe_subscription_deleted",
          stripe_subscription_id: subscriptionId,
        },
      });
      break;
    }

    case "checkout.session.expired": {
      const session = event.data.object as Stripe.Checkout.Session;
      const organizationId = session.client_reference_id;

      if (organizationId) {
        await supabase.from("audit_logs").insert({
          action: "checkout_abandoned",
          resource_type: "subscription",
          resource_id: organizationId,
          metadata: {
            stripe_session_id: session.id,
            plan: session.metadata?.plan,
          },
        });
      }
      break;
    }

    default:
      console.info(`Unhandled Stripe event type: ${event.type}`);

      await supabase.from("audit_logs").insert({
        action: "webhook_unhandled_event_type",
        resource_type: "stripe_event",
        metadata: {
          stripe_event_id: event.id,
          event_type: event.type,
        },
      });
  }
}
