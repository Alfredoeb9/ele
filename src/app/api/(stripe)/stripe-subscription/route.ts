import { headers } from "next/headers";
import type { NextRequest } from "next/server";
import type Stripe from "stripe";
import { stripe } from "@/lib/stripe";
import { db } from "@/server/db";
import { subscription } from "@/server/db/schema";
import { env } from "@/env";

type Metadata = {
  userId: string;
  credits: string;
};

async function saveSubscription(stripeSubscription: Stripe.Subscription) {
  const userId = stripeSubscription.metadata.userId;

  if (!userId) {
    throw new Error("Subscription is missing userId metadata");
  }

  const price = stripeSubscription.items.data[0]?.price;

  await db
    .insert(subscription)
    .values({
      id: stripeSubscription.id,
      userId,
      stripeSubscriptionId: stripeSubscription.id,
      stripePriceId: price?.id ?? null,
      stripeCustomerId:
        typeof stripeSubscription.customer === "string"
          ? stripeSubscription.customer
          : stripeSubscription.customer.id,
      stripeSubscriptionStatus: stripeSubscription.status,
      stripeCurrentPeriodEnd: stripeSubscription.current_period_end,
    })
    .onConflictDoUpdate({
      target: subscription.id,
      set: {
        stripeSubscriptionId: stripeSubscription.id,
        stripePriceId: price?.id ?? null,
        stripeCustomerId:
          typeof stripeSubscription.customer === "string"
            ? stripeSubscription.customer
            : stripeSubscription.customer.id,
        stripeSubscriptionStatus: stripeSubscription.status,
        stripeCurrentPeriodEnd: stripeSubscription.current_period_end,
        updatedAt: new Date(),
      },
    });
}

export async function POST(req: NextRequest) {
  const body = await req.text();
  const signature = headers().get("Stripe-Signature") ?? "";

  let event: Stripe.Event;

  try {
    event = stripe.webhooks.constructEvent(
      body,
      signature,
      env.STRIPE_WEBHOOK_SECRET,
    );
  } catch (error) {
    return new Response(
      `Webhook Error: ${
        error instanceof Error ? error.message : "Unknown error"
      }`,
      { status: 400 },
    );
  }

  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const session = event.data.object as Stripe.Checkout.Session;

        if (!session.subscription) {
          throw new Error("Checkout session has no subscription");
        }

        const stripeSubscription = await stripe.subscriptions.retrieve(
          typeof session.subscription === "string"
            ? session.subscription
            : session.subscription.id,
        );

        await saveSubscription(stripeSubscription);
        break;
      }

      case "customer.subscription.updated":
      case "customer.subscription.deleted": {
        const stripeSubscription = event.data.object as Stripe.Subscription;
        await saveSubscription(stripeSubscription);
        break;
      }

      case "invoice.payment_failed": {
        const invoice = event.data.object as Stripe.Invoice;

        if (invoice.subscription) {
          const stripeSubscription = await stripe.subscriptions.retrieve(
            typeof invoice.subscription === "string"
              ? invoice.subscription
              : invoice.subscription.id,
          );

          await saveSubscription(stripeSubscription);
        }
        break;
      }

      default:
        console.log(`Unhandled Stripe event: ${event.type}`);
    }

    return new Response(null, { status: 200 });
  } catch (error) {
    console.error("Stripe subscription webhook failed", error);
    return new Response("Webhook processing failed", { status: 500 });
  }
}