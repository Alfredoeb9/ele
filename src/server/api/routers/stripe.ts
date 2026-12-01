// import { z } from "zod";
// import { createTRPCRouter, protectedProcedure } from "../trpc";
// import { stripeAccount, transactions } from "@/server/db/schema";
// import { eq, and, gte, sql } from "drizzle-orm";
// import { TRPCError } from "@trpc/server";
// import { env } from "@/env";
// import { stripe } from "@/lib/stripe";

// const FEE_PERCENTAGE = 0.035;

// function toInternalError(
//   error: unknown,
//   message: string,
// ): TRPCError {
//   if (error instanceof TRPCError) {
//     return error;
//   }

//   return new TRPCError({
//     code: "INTERNAL_SERVER_ERROR",
//     message,
//     cause: error,
//   });
// }

// export const stripeRouter = createTRPCRouter({
//   updateStripeBalance: protectedProcedure
//     .input(
//       z.object({
//         stripeId: z.string().min(1),
//         paymentIntentId: z.string().startsWith("pi_"),
//       }),
//     )
//     .mutation(async ({ ctx, input }) => {
//       try {
//         // Step 1: Get the current balance from the database
//         const currentAccount = await ctx.db.query.stripeAccount.findFirst({
//           where: eq(stripeAccount.userId, ctx.session.user.id),
//         });

//         if (!currentAccount) {
//           throw new TRPCError({
//             code: "NOT_FOUND",
//             message: "Stripe account not found",
//           });
//         }

//         // Get current balance, defaulting to 0 if null/undefined
//         const currentBalance = currentAccount.balance
//           ? parseFloat(currentAccount.balance.toString())
//           : 0;
        
//         const paymentIntent = await stripe.paymentIntents.retrieve(input.paymentIntentId);

//         if (paymentIntent.status !== "succeeded") {
//           throw new TRPCError({
//             code: "BAD_REQUEST",
//             message: "Payment has not succeeded",
//           });
//         }

//         if (paymentIntent.currency !== "usd") {
//           throw new TRPCError({
//             code: "BAD_REQUEST",
//             message: "Unsupported currency",
//           });
//         }

//         if (paymentIntent.metadata.userId !== ctx.session.user.id) {
//           throw new TRPCError({ code: "FORBIDDEN" });
//         }

//         // Step 2: Calculate new balance by adding payment amount
//         // Convert payment amount from cents to dollars if needed
//         const depositCents = paymentIntent.amount_received;
//         // const paymentAmountDollars = paymentIntent / 100;
//         const currentBalanceCents = Number(currentAccount.balance ?? 0);
//         const newBalanceCents = currentBalanceCents + paymentIntent.amount_received;

//         // Step 3: Update the stripe account with the new balance
//         await ctx.db
//           .update(stripeAccount)
//           .set({ balance: newBalanceCents })
//           .where(eq(stripeAccount.stripeId, input.stripeId));

//         // Step 4: Record the transaction
//         await ctx.db.insert(transactions).values({
//           transactionId: paymentIntent.id,
//           accountId: input.stripeId,
//           withdrawAmt: 0,
//           depositAmt: paymentIntent.amount_received,
//           balance: newBalanceCents,
//           transactionsDate: new Date(),
//         });

//         return {
//           success: true,
//           previousBalance: currentBalance,
//           deposit: paymentIntent.amount_received,
//           newBalance: newBalanceCents,
//         };
//       } catch (error) {
//         console.error("Error updating stripe balance:", error);
//         throw new TRPCError({
//           code: "INTERNAL_SERVER_ERROR",
//           message: "Failed to update balance",
//         });
//       }

//       // Step 3: Record the transaction in your database
//       // Using the current balance + new amount
//       // const newBalance = currentBalance + amountValue;

//       // await db.insert(transactions).values({
//       //   transactionId: crypto.randomUUID(),
//       //   accountId: stripeId,
//       //   withdrawAmt: 0, // Your schema uses text for these fields
//       //   depositAmt: (paymentIntent.amount / 100), // Convert cents to dollars as string
//       //   balance: newBalance, // Convert the new balance to string
//       // });
//     }),

//   withdrawCash: protectedProcedure
//     .input(
//       z.object({
//         stripeId: z.string().min(1),
//         amountCents: z.number().positive(),
//       }),
//     )
//     .mutation(async ({ ctx, input }) => {

//       const [reservedAccount] = await ctx.db
//         .update(stripeAccount)
//         .set({
//           balance: sql`${stripeAccount.balance} - ${input.amountCents}`,
//         })
//         .where(
//           and(
//             eq(stripeAccount.userId, ctx.session.user.id),
//             gte(stripeAccount.balance, input.amountCents),
//           ),
//         )
//         .returning();

//       if (!reservedAccount?.stripeId) {
//         throw new TRPCError({
//           code: "BAD_REQUEST",
//           message: "Insufficient balance or Stripe account not found",
//         });
//       }

//       const requestedCents = input.amountCents;
//       const feeCents = Math.round(requestedCents * 0.035);
//       const payoutCents = requestedCents - feeCents;
      
//       const currBalanceInCents = input.currentBalance * 100;
//       const currWithDrawAmountInCents = input.amount * 100;

//       console.log("currWithDraw", currBalanceInCents);
//       console.log("currWithDrawAmountInCents", currWithDrawAmountInCents);
//       try {
//         //   // Step 1: Validate account and inputs
//         if (currWithDrawAmountInCents < 100) {
//           throw new TRPCError({
//             code: "BAD_REQUEST",
//             message: "Withdrawal amount must be at least $1.00",
//           });
//         }
        
//         // eslint-disable-next-line @typescript-eslint/no-inferrable-types
//         const FEE_PERCENTAGE: number = 3.5; // 3.5%
//         const feeAmount: number = parseFloat(
//           (input.amount * (FEE_PERCENTAGE / 100)).toFixed(2),
//         );
//         console.log("feeAmount", feeAmount * 100);
//         const amountAfterFeeInCents =
//           currWithDrawAmountInCents - feeAmount * 100;

//         const newBalance = currBalanceInCents - amountAfterFeeInCents;

//         console.log("amountAfterFee", amountAfterFeeInCents);
//         console.log("newBalance", newBalance);

//         //   // Ensure minimum withdrawal is still met after fee
//         if (amountAfterFeeInCents < 100) {
//           throw new TRPCError({
//             code: "BAD_REQUEST",
//             message: `After ${FEE_PERCENTAGE}% fee, withdrawal amount must be at least $1.00. Please withdraw a larger amount.`,
//           });
//         }

//         // const stripeBalance = await stripe.balance.retrieve({
//         //   stripeAccount: input.stripeId,
//         // });

//         //   console.log("stipeAccount", stripeBalance);

//         //   // Calculate total available balance in cents
//         //   const availableBalance = stripeBalance.available.reduce(
//         //     (sum, bal) => sum + (bal.currency === "usd" ? bal.amount : 0),
//         //     0,
//         //   );

//         if (newBalance < currWithDrawAmountInCents) {
//           throw new TRPCError({
//             code: "BAD_REQUEST",
//             message: `Insufficient available balance. Available: $${(newBalance / 100).toFixed(2)}, Requested: $${(currWithDrawAmountInCents * 100).toFixed(2)}`,
//           });
//         }

//         //   // Also update our database with the real available balance
//         // const realBalanceInDollars = newBalance;

//         // console.log("reaLbALANCE", realBalanceInDollars);

//         //   // create a payout to transer funds from the connected account to their bank account
//         const payout = await stripe.payouts.create(
//           {
//             amount: amountAfterFeeInCents, // convert dollars to cents and  ensure it's an integer
//             currency: "usd",
//             description: `Withdrawal from Ele platform (${FEE_PERCENTAGE}% fee applied)`,
//             metadata: {
//               userId: ctx.session.user.id,
//               originalAmount: input.amount,
//               feeAmount: feeAmount,
//               feePercentage: FEE_PERCENTAGE,
//             },
//             method: "standard",
//           },
//           {
//             stripeAccount: input.stripeId,
//           },
//         );

//         console.log("payout", payout);

//         await ctx.db
//           .update(stripeAccount)
//           .set({ balance: newBalance })
//           .where(eq(stripeAccount.stripeId, input.stripeId));

//         //   // Step 5: Create a transfer to collect the fee to your platform account
//         const feeTransfer = await stripe.transfers.create({
//           amount: feeAmount * 100,
//           currency: "usd",
//           destination: env.STRIPE_PLATFORM_ACCOUNT_ID,
//           description: `${FEE_PERCENTAGE}% fee for withdrawal`,
//           metadata: {
//             userId: ctx.session.user.id,
//             connectedAccountId: input.stripeId,
//             withdrawalAmount: input.amount,
//             feePercentage: FEE_PERCENTAGE,
//           },
//           transfer_group: `withdrawal_${crypto.randomUUID()}`,
//         });

//         console.log("Fee transfer created:", feeTransfer);

//         //   // Step 5: Get the current balance from our database
//         // const currentAccount = await ctx.db.query.stripeAccount.findFirst({
//         //   where: (account, { eq }) => eq(account.stripeId, input.stripeId),
//         // });

//         // if (!currentAccount) {
//         //   throw new TRPCError({
//         //     code: "NOT_FOUND",
//         //     message: "Stripe account not found in database",
//         //   });
//         // }

//         //   // Get current balance, defaulting to 0 if null/undefined
//         // const currentBalance = currentAccount.balance
//         //   ? parseFloat(currentAccount.balance?.toString())
//         //   : 0;

//         // console.log("current", currentBalance);

//         //   // Step 6: Update the balance in database
//         //   // Note: Deduct the full amount (including fee) from user's balance
//         // const newBalance = realBalanceInDollars - amountAfterFeeInCents;

//         // await ctx.db
//         //   .update(stripeAccount)
//         //   .set({ balance: newBalance })
//         //   .where(eq(stripeAccount.stripeId, input.stripeId));

//         //   // Record the transaction
//         await ctx.db.insert(transactions).values({
//           transactionId: crypto.randomUUID(),
//           accountId: input.stripeId,
//           withdrawAmt: input.amount,
//           depositAmt: 0,
//           balance: newBalance,
//           transactionsDate: new Date(), // Unix timestamp in seconds
//         });

//         return {
//           success: true,
//           payoutId: payout.id,
//           newBalance: newBalance / 100,
//         };
//       } catch (error) {
//         console.error("Withdrawal error:", error);
//         if (error instanceof TRPCError) {
//           throw error;
//         }
//         throw new TRPCError({
//           code: "INTERNAL_SERVER_ERROR",
//           message:
//             error instanceof Error
//               ? error.message
//               : "Failed to process withdrawal",
//         });
//       }
//     }),
// });


import { z } from "zod";
import { and, eq, gte, sql } from "drizzle-orm";
import { TRPCError } from "@trpc/server";

import {
  createTRPCRouter,
  protectedProcedure,
} from "@/server/api/trpc";
import { stripeAccount, transactions } from "@/server/db/schema";
import { stripe } from "@/lib/stripe";

const FEE_PERCENTAGE = 0.035;

function toInternalError(
  error: unknown,
  message: string,
): TRPCError {
  if (error instanceof TRPCError) {
    return error;
  }

  return new TRPCError({
    code: "INTERNAL_SERVER_ERROR",
    message,
    cause: error,
  });
}

export const stripeRouter = createTRPCRouter({
  updateStripeBalance: protectedProcedure
    .input(
      z.object({
        paymentIntentId: z.string().startsWith("pi_"),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      try {
        const paymentIntent = await stripe.paymentIntents.retrieve(
          input.paymentIntentId,
        );

        if (paymentIntent.status !== "succeeded") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Payment has not succeeded",
          });
        }

        if (paymentIntent.currency !== "usd") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Unsupported payment currency",
          });
        }

        if (paymentIntent.metadata.userId !== ctx.session.user.id) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Payment does not belong to this user",
          });
        }

        const depositCents = paymentIntent.amount_received;

        if (!Number.isInteger(depositCents) || depositCents <= 0) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Invalid payment amount",
          });
        }

        return await ctx.db.transaction(async (tx) => {
          const [ledgerEntry] = await tx
            .insert(transactions)
            .values({
              transactionId: paymentIntent.id,
              accountId: ctx.session.user.id,
              withdrawAmt: 0,
              depositAmt: depositCents,
              balance: 0,
            })
            .onConflictDoNothing()
            .returning();

          // The PaymentIntent was already credited.
          if (!ledgerEntry) {
            const account =
              await tx.query.stripeAccount.findFirst({
                where: eq(
                  stripeAccount.userId,
                  ctx.session.user.id,
                ),
              });

            return {
              success: true,
              alreadyProcessed: true,
              previousBalanceCents: Number(account?.balance ?? 0),
              depositCents: 0,
              newBalanceCents: Number(account?.balance ?? 0),
            };
          }

          const [updatedAccount] = await tx
            .update(stripeAccount)
            .set({
              balance: sql`${stripeAccount.balance} + ${depositCents}`,
            })
            .where(
              eq(
                stripeAccount.userId,
                ctx.session.user.id,
              ),
            )
            .returning();

          if (!updatedAccount) {
            throw new TRPCError({
              code: "NOT_FOUND",
              message: "Stripe account not found",
            });
          }

          const newBalanceCents = Number(
            updatedAccount.balance ?? 0,
          );

          await tx
            .update(transactions)
            .set({
              balance: newBalanceCents,
            })
            .where(
              eq(
                transactions.transactionId,
                paymentIntent.id,
              ),
            );

          return {
            success: true,
            alreadyProcessed: false,
            previousBalanceCents:
              newBalanceCents - depositCents,
            depositCents,
            newBalanceCents,
          };
        });
      } catch (error) {
        console.error("Error updating Stripe balance:", error);
        throw toInternalError(
          error,
          "Failed to update balance",
        );
      }
    }),

  withdrawCash: protectedProcedure
    .input(
      z.object({
        amountCents: z.number().int().min(100),
        withdrawalId: z.string().uuid(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const feeCents = Math.round(
        input.amountCents * FEE_PERCENTAGE,
      );
      const payoutCents = input.amountCents - feeCents;

      if (payoutCents < 100) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            "After the fee, the payout must be at least $1.00",
        });
      }

      let reservedAccount:
        | typeof stripeAccount.$inferSelect
        | undefined;

      try {
        const existingTransaction =
          await ctx.db.query.transactions.findFirst({
            where: eq(
              transactions.transactionId,
              `withdrawal:${input.withdrawalId}`,
            ),
          });

        if (existingTransaction) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "Withdrawal has already been submitted",
          });
        }

        // Reserve the authenticated user's balance atomically.
        const reservation = await ctx.db.transaction(async (tx) => {
          const [account] = await tx
            .update(stripeAccount)
            .set({
              balance: sql`${stripeAccount.balance} - ${input.amountCents}`,
            })
            .where(
              and(
                eq(
                  stripeAccount.userId,
                  ctx.session.user.id,
                ),
                gte(
                  stripeAccount.balance,
                  input.amountCents,
                ),
              ),
            )
            .returning();

          if (!account?.stripeId) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message:
                "Insufficient balance or Stripe account not found",
            });
          }

          await tx.insert(transactions).values({
            transactionId: `withdrawal:${input.withdrawalId}`,
            accountId: ctx.session.user.id,
            withdrawAmt: input.amountCents,
            depositAmt: 0,
            balance: Number(account.balance ?? 0),
          });

          return account;
        });

        reservedAccount = reservation;

        const connectedAccountBalance =
          await stripe.balance.retrieve(
            {},
            {
              stripeAccount: reservedAccount.stripeId!,
            },
          );

        const availableUsdBalance =
          connectedAccountBalance.available
            .filter((balance) => balance.currency === "usd")
            .reduce(
              (total, balance) => total + balance.amount,
              0,
            );

        if (availableUsdBalance < payoutCents) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              "The Stripe account has insufficient available funds",
          });
        }

        const payout = await stripe.payouts.create(
          {
            amount: payoutCents,
            currency: "usd",
            method: "standard",
            description: "ELE cash withdrawal",
            metadata: {
              userId: ctx.session.user.id,
              withdrawalId: input.withdrawalId,
              requestedCents: String(input.amountCents),
              feeCents: String(feeCents),
            },
          },
          {
            stripeAccount: reservedAccount.stripeId!,
            idempotencyKey: `withdrawal:${input.withdrawalId}`,
          },
        );

        return {
          success: true,
          payoutId: payout.id,
          requestedCents: input.amountCents,
          feeCents,
          payoutCents,
          newBalanceCents: Number(
            reservedAccount.balance ?? 0,
          ),
        };
      } catch (error) {
        // Restore the reservation if Stripe did not create the payout.
        if (reservedAccount) {
          await ctx.db.transaction(async (tx) => {
            await tx
              .delete(transactions)
              .where(
                eq(
                  transactions.transactionId,
                  `withdrawal:${input.withdrawalId}`,
                ),
              );

            await tx
              .update(stripeAccount)
              .set({
                balance: sql`${stripeAccount.balance} + ${input.amountCents}`,
              })
              .where(
                eq(
                  stripeAccount.userId,
                  ctx.session.user.id,
                ),
              );
          });
        }

        console.error("Withdrawal error:", error);
        throw toInternalError(error, "Failed to process withdrawal");
      }
    }),
});