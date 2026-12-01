import { z } from "zod";
import { and, desc, eq, gt, isNull, or, sql } from "drizzle-orm";
import { gte } from "drizzle-orm";
import { createHash, randomBytes } from "crypto";
import bcrypt from "bcryptjs";
import { TRPCError } from "@trpc/server";
import {
  createTRPCRouter,
  protectedProcedure,
  publicProcedure,
  type Context,
} from "@/server/api/trpc";
import {
  authRecoveryTokens,
  authRequestLimits,
  followsTables,
  gamerTags,
  notificationsTable,
  socialTags,
  stripeAccount,
  teamMembersTable,
  teams,
  tickets,
  users,
  usersRecordTable,
} from "@/server/db/schema";
import { createRandomUUID } from "@/lib/utils/utils";
import { env } from "@/env";

const normalizeEmail = (email: string) => email.trim().toLowerCase();
const normalizeUsername = (username: string) => username.trim().toLowerCase();
const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");

async function limitAuthRequests(
  ctx: Pick<Context, "db" | "clientIp">,
  action: string,
  identifier: string,
  limit: number,
  windowMs: number,
) {
  const now = Date.now();
  const limits = [
    { identifier, limit },
    ...(ctx.clientIp
      ? [{ identifier: `ip:${ctx.clientIp}`, limit: Math.max(10, limit * 5) }]
      : []),
  ];

  for (const requestLimit of limits) {
    const key = hashToken(`${action}:${requestLimit.identifier}`);
    const [record] = await ctx.db
      .insert(authRequestLimits)
      .values({ key, windowStartedAt: now, requestCount: 1 })
      .onConflictDoUpdate({
        target: authRequestLimits.key,
        set: {
          windowStartedAt: sql`CASE WHEN ${authRequestLimits.windowStartedAt} <= ${now - windowMs} THEN ${now} ELSE ${authRequestLimits.windowStartedAt} END`,
          requestCount: sql`CASE WHEN ${authRequestLimits.windowStartedAt} <= ${now - windowMs} THEN 1 ELSE ${authRequestLimits.requestCount} + 1 END`,
        },
      })
      .returning({ requestCount: authRequestLimits.requestCount });

    if ((record?.requestCount ?? requestLimit.limit + 1) > requestLimit.limit) {
      throw new TRPCError({
        code: "TOO_MANY_REQUESTS",
        message: "Too many requests. Please try again later.",
      });
    }
  }
}

export const userRouter = createTRPCRouter({
  create: publicProcedure
    .input(
      z.object({
        email: z.string().trim().email().max(255).transform(normalizeEmail),
        password: z.string().min(10).max(128),
        username: z
          .string()
          .trim()
          .min(3)
          .max(30)
          .regex(/^[a-zA-Z0-9_]+$/)
          .transform(normalizeUsername),
        firstName: z.string().trim().min(1).max(100),
        lastName: z.string().trim().min(1).max(100),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await limitAuthRequests(
        ctx,
        "signup",
        input.email,
        3,
        60 * 60 * 1000,
      );

      const duplicate = await ctx.db.query.users.findFirst({
        where: eq(users.email, input.email),
        columns: { id: true },
      });
      if (duplicate) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "An account with this email already exists.",
        });
      }
      const duplicateUsername = await ctx.db.query.users.findFirst({
        where: eq(users.username, input.username),
        columns: { id: true },
      });
      if (duplicateUsername) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "This username is already in use.",
        });
      }

      const userId = crypto.randomUUID();
      const hashedPassword = await bcrypt.hash(input.password, 12);
      const token = randomBytes(32).toString("hex");
      await ctx.db.transaction(async (tx) => {
        await tx.insert(users).values({
          id: userId,
          email: input.email,
          password: hashedPassword,
          username: input.username,
          firstName: input.firstName,
          lastName: input.lastName,
        });
        await tx.insert(stripeAccount).values({
          stripeId: crypto.randomUUID(),
          username: input.username,
          userId,
          balance: 0,
        });
        await tx.insert(authRecoveryTokens).values({
          tokenHash: hashToken(token),
          userId,
          purpose: "email_verification",
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        });
      });

      const { sentVerifyUserEmail } = await import(
        "@/app/api/auth/[...nextauth]/mailer"
      );
      try {
        await sentVerifyUserEmail(
          input.email,
          `${input.firstName} ${input.lastName}`,
          `${env.REACT_APP_BASE_URL}/verify-email/${token}`,
        );
      } catch (error) {
        console.error("Verification email delivery failed", error);
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message:
            "Your account was created, but the verification email could not be sent. Please request a new email from the sign-in page.",
        });
      }
      return "Account created. Check your email to verify it.";
    }),

  verifyUser: publicProcedure
    .input(
      z.object({
        token: z.string().min(1),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await limitAuthRequests(
        ctx,
        "verify-email",
        hashToken(input.token),
        5,
        15 * 60 * 1000,
      );
      return ctx.db.transaction(async (tx) => {
        const [token] = await tx
          .update(authRecoveryTokens)
          .set({ consumedAt: new Date() })
          .where(
            and(
              eq(authRecoveryTokens.tokenHash, hashToken(input.token)),
              gt(authRecoveryTokens.expiresAt, new Date()),
              isNull(authRecoveryTokens.consumedAt),
              or(
                eq(authRecoveryTokens.purpose, "email_verification"),
                eq(authRecoveryTokens.purpose, "email_change"),
              ),
            ),
          )
          .returning();
        if (!token) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "This verification link is invalid or has expired.",
          });
        }

        if (token.purpose === "email_change") {
          if (!token.targetEmail) {
            throw new TRPCError({
              code: "INTERNAL_SERVER_ERROR",
              message: "Email change token is missing its destination.",
            });
          }
          await tx
            .update(users)
            .set({ email: token.targetEmail })
            .where(eq(users.id, token.userId));
        } else {
          await tx
            .update(users)
            .set({ isVerified: true })
            .where(eq(users.id, token.userId));

          const user = await tx.query.users.findFirst({
            where: eq(users.id, token.userId),
            columns: { username: true },
          });
          if (!user?.username) {
            throw new TRPCError({
              code: "NOT_FOUND",
              message: "User not found.",
            });
          }
          await tx.insert(usersRecordTable).values({
            id: createRandomUUID(),
            userId: token.userId,
            userName: user.username,
          });
        }
        return "success";
      });
    }),

  resendVerification: publicProcedure
    .input(z.object({ email: z.string().trim().email().max(255) }))
    .mutation(async ({ ctx, input }) => {
      const email = normalizeEmail(input.email);
      await limitAuthRequests(ctx, "resend-verification", email, 3, 60 * 60 * 1000);
      const generic =
        "If your account needs verification, an email will be sent shortly.";
      const user = await ctx.db.query.users.findFirst({
        where: eq(users.email, email),
      });
      if (!user || user.isVerified) return generic;

      const tokenValue = randomBytes(32).toString("hex");
      await ctx.db.transaction(async (tx) => {
        await tx
          .update(authRecoveryTokens)
          .set({ consumedAt: new Date() })
          .where(
            and(
              eq(authRecoveryTokens.userId, user.id),
              eq(authRecoveryTokens.purpose, "email_verification"),
              isNull(authRecoveryTokens.consumedAt),
            ),
          );
        await tx.insert(authRecoveryTokens).values({
          tokenHash: hashToken(tokenValue),
          userId: user.id,
          purpose: "email_verification",
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        });
      });

      try {
        const { sentVerifyUserEmail } = await import(
          "@/app/api/auth/[...nextauth]/mailer"
        );
        await sentVerifyUserEmail(
          email,
          `${user.firstName ?? ""} ${user.lastName ?? ""}`.trim(),
          `${env.REACT_APP_BASE_URL}/verify-email/${tokenValue}`,
        );
      } catch (error) {
        console.error("Verification email delivery failed", error);
      }
      return generic;
    }),

  requestPasswordReset: publicProcedure
    .input(z.object({ email: z.string().trim().email().max(255) }))
    .mutation(async ({ ctx, input }) => {
      const email = normalizeEmail(input.email);
      await limitAuthRequests(ctx, "password-reset", email, 3, 60 * 60 * 1000);
      const generic =
        "If an account exists for that email, password reset instructions will be sent.";
      const user = await ctx.db.query.users.findFirst({
        where: eq(users.email, email),
      });
      if (!user || !user.isVerified) return generic;

      const tokenValue = randomBytes(32).toString("hex");
      await ctx.db.transaction(async (tx) => {
        await tx
          .update(authRecoveryTokens)
          .set({ consumedAt: new Date() })
          .where(
            and(
              eq(authRecoveryTokens.userId, user.id),
              eq(authRecoveryTokens.purpose, "password_reset"),
              isNull(authRecoveryTokens.consumedAt),
            ),
          );
        await tx.insert(authRecoveryTokens).values({
          tokenHash: hashToken(tokenValue),
          userId: user.id,
          purpose: "password_reset",
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        });
      });

      try {
        const { sendResetPasswordLink } = await import(
          "@/app/api/auth/[...nextauth]/mailer"
        );
        await sendResetPasswordLink(
          email,
          `${user.firstName ?? ""} ${user.lastName ?? ""}`.trim(),
          `${env.REACT_APP_BASE_URL}/reset-password/${tokenValue}`,
        );
      } catch (error) {
        console.error("Password reset email delivery failed", error);
      }
      return generic;
    }),

  resetPassword: publicProcedure
    .input(
      z.object({
        token: z.string().min(1).max(256),
        password: z.string().min(10).max(128),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await limitAuthRequests(
        ctx,
        "password-reset-token",
        hashToken(input.token),
        5,
        60 * 60 * 1000,
      );
      const password = await bcrypt.hash(input.password, 12);
      await ctx.db.transaction(async (tx) => {
        const [token] = await tx
          .update(authRecoveryTokens)
          .set({ consumedAt: new Date() })
          .where(
            and(
              eq(authRecoveryTokens.tokenHash, hashToken(input.token)),
              eq(authRecoveryTokens.purpose, "password_reset"),
              gt(authRecoveryTokens.expiresAt, new Date()),
              isNull(authRecoveryTokens.consumedAt),
            ),
          )
          .returning({ userId: authRecoveryTokens.userId });
        if (token) {
          await tx
            .update(users)
            .set({ password })
            .where(eq(users.id, token.userId));
        }
      });
      return "If the reset link was valid, the password has been updated.";
    }),

  getSingleUser: protectedProcedure
  .query(async ({ ctx }) => {
    return ctx.db.query.users.findFirst({
      where: eq(users.id, ctx.session.user.id),
      columns:{
        password: false,
      },
      with: {
        subscription: true,
        stripeAccount: true,
      },
    });
  }),

  getSingleUserByTeamId: protectedProcedure
    .input(
      z.object({
        gameId: z.string().min(1),
        pathname: z.string().min(1).optional(),
        cat: z.string().min(1).optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const currentUser = await ctx.db.query.users.findFirst({
        where: eq(users.id, ctx.session.user.id),
        columns: { password: false },
        with: {
          teams: {
            where: (team, { and, eq }) =>
              and(
                eq(team.gameTitle, input.gameId),
                ...(input.cat ? [eq(team.teamCategory, input.cat)] : []),
              ),
          },
        },
      });
      if (!currentUser) {
        throw new TRPCError({ code: "NOT_FOUND", message: "User not found." });
      }
      return currentUser;
    }),

  getSingleUserWithTeams: protectedProcedure
    .input(
      z.object({
        email: z.string().min(1).optional(),
        username: z.string().min(1).optional(),
        path: z.string().min(1).optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      try {
        if (input.username) {
          if (input.path === "profile") {
            const currentUser = await ctx.db.query.users.findFirst({
              where: eq(users.username, input.username),
              columns: {
                password: false,
              },
              with: {
                gamerTags: true,
                follows: true,
                userRecord: true,
                teams: {
                  with: {
                    tournamentsEnrolled: true,
                  },
                },
                stripeAccount: true,
                matches: true,
              },
            });

            if (!currentUser) throw new Error("No user with such credentials");

            await ctx.db
              .update(users)
              .set({
                profileViews: sql`${users.profileViews} + 1`,
              })
              .where(eq(users.username, input.username));

            return currentUser;
          } else {
            const currentUser = await ctx.db.query.users.findFirst({
              where: eq(users.username, input.username),
              with: {
                teams: true,
              },
            });

            if (!currentUser) throw new Error("No user with such credentials");

            return currentUser;
          }
        } else if (input.email) {
          const currentUser = await ctx.db.query.users.findFirst({
            where: eq(users.email, input.email),
            columns: {
              password: false,
            },
            with: {
              teams: true,
            },
          });

          if (!currentUser) throw new Error("No user with such credentials");

          return currentUser;
        }
      } catch (error) {
        throw new Error(error as string);
      }
    }),

  getSingleUserWithTeamMembers: protectedProcedure
    .query(async ({ ctx }) => {
      try {
        const userId = ctx.session.user.id;

        const currentUserWithTeamMembers = await ctx.db.query.users.findFirst({
          where: eq(users.id, userId),
          columns: {
            password: false,
          },
          with: {
            teams: {
              with: {
                members: true,
                record: true,
              },
            },
          },
        });

        if (!currentUserWithTeamMembers)
          throw new Error("Error occured getting user data");

        return currentUserWithTeamMembers;
      } catch (error) {
        throw new Error(error as string);
      }
    }),

  getSingleUserWithAccountInfo: protectedProcedure
    .query(async ({ ctx }) => {
      try {
        const userId = ctx.session.user.id;

        const currentUserWithAccountInfo = await ctx.db.query.users.findFirst({
          where: eq(users.id, userId),
          columns: {
            password: false,
          },
          with: {
            gamerTags: true,
          },
        });

        if (!currentUserWithAccountInfo)
          throw new Error("No user with such credentials");

        return currentUserWithAccountInfo;
      } catch (error) {
        throw new Error(error as string);
      }
    }),

  getAllUsersRecords: publicProcedure.query(async ({ ctx }) => {
    try {
      return await ctx.db
        .select()
        .from(usersRecordTable)
        .orderBy(desc(usersRecordTable.wins));
    } catch {
      throw new Error("Error retrieivng leaderboard data");
    }
  }),

  sendFriendRequest: protectedProcedure
    .input(
      z.object({
        targetUsername: z.string().min(1),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      try {
        const senderId = ctx.session.user.id;
        const senderUsername = ctx.session.user.username;

        const isUserActive = await ctx.db
          .select()
          .from(users)
          .where(eq(users.username, input.targetUsername));

        if (isUserActive.length <= 0) throw new Error("No user found");

        const isFriendRequestSent = await ctx.db
          .select()
          .from(notificationsTable)
          .where(
            and(
              eq(notificationsTable.type, "invite"),
              eq(notificationsTable.from, senderId),
              eq(notificationsTable.userName, senderUsername),
            ),
          );
        
        if (isFriendRequestSent.length > 0)
          throw new Error("You have already sent user a friend request");

        const sentRequest = await ctx.db.insert(notificationsTable).values({
          userId: isUserActive[0].id, // target
          from: senderId,
          isRead: false,
          type: "invite",
          id: crypto.randomUUID(),
          userName: senderUsername,
        });

        return sentRequest;
      } catch (error) {
        throw new Error(error as string);
      }
    }),

  acceptFriendRequest: protectedProcedure
    .input(z.object({ id: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.session.user.id;
      return ctx.db.transaction(async (tx) => {
        const notification = await tx.query.notificationsTable.findFirst({
          where: and(
            eq(notificationsTable.id, input.id),
            eq(notificationsTable.userId, userId),
          ),
        });
        if (!notification) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Invitation not found.",
          });
        }
        if (
          notification.type === "team-invite" &&
          (!notification.expiresAt ||
            notification.expiresAt.getTime() <= Date.now())
        ) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: "This team invitation has expired.",
          });
        }

        if (notification.type === "invite") {
          const [consumed] = await tx
            .delete(notificationsTable)
            .where(
              and(
                eq(notificationsTable.id, input.id),
                eq(notificationsTable.userId, userId),
                eq(notificationsTable.type, "invite"),
              ),
            )
            .returning({ id: notificationsTable.id });
          if (!consumed) {
            throw new TRPCError({
              code: "CONFLICT",
              message: "This invitation has already been used.",
            });
          }
          await tx.insert(followsTables).values({
            targetUser: notification.from,
            userId,
          });
          return "user is now your friend";
        }

        if (!notification.resourceId) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Invitation does not identify a team.",
          });
        }
        const team = await tx.query.teams.findFirst({
          where: eq(teams.id, notification.resourceId),
        });
        if (!team) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Team not found." });
        }

        const [consumed] = await tx
          .delete(notificationsTable)
          .where(
            and(
              eq(notificationsTable.id, input.id),
              eq(notificationsTable.userId, userId),
              eq(notificationsTable.type, "team-invite"),
              gt(notificationsTable.expiresAt, new Date()),
            ),
          )
          .returning({ id: notificationsTable.id });
        if (!consumed) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "This invitation has expired or has already been used.",
          });
        }

        await tx.insert(teamMembersTable).values({
          userId,
          inviteId: notification.id,
          teamId: team.id,
          teamName: team.team_name,
          game: team.gameTitle,
          userName: ctx.session.user.username ?? "",
          role: "member",
        });
        return "team invitation accepted";
      });
    }),

  declineRequest: protectedProcedure
    .input(
      z.object({
        notificationID: z.string().min(1),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      try {
        const userId = ctx.session.user.id;
        // remove from notification table
        await ctx.db
          .delete(notificationsTable)
          .where(and(eq(notificationsTable.id, input.notificationID), eq(notificationsTable.userId, userId)));

        return "user declined request";
      } catch (error) {
        throw new Error(error as string);
      }
    }),

  getNotifications: protectedProcedure
    .query(async ({ ctx }) => {
      try {
        const userId = ctx.session.user.id;

        const getNotification = await ctx.db
          .select()
          .from(notificationsTable)
          .where(eq(notificationsTable.userId, userId));

        return getNotification;
      } catch (error) {
        throw new Error(error as string);
      }
    }),

  messageRead: protectedProcedure
    .input(
      z.object({
        isRead: z.boolean(),
        notificationId: z.string().min(1),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      try {
        return await ctx.db
          .update(notificationsTable)
          .set({
            isRead: input.isRead,
          })
          .where(and(eq(notificationsTable.id, input.notificationId), eq(notificationsTable.userId, ctx.session.user.id)));
      } catch (error) {
        throw new Error(error as string);
      }
    }),

  getUserWithFriends: protectedProcedure
    .query(async ({ ctx }) => {
      try {
        const userId = ctx.session.user.id;

        const userWithFriends = await ctx.db
          .select()
          .from(followsTables)
          .where(eq(followsTables.userId, userId));

        if (!userWithFriends) {
          throw new Error("No friends found");
        }

        // get all users profiles
        const allFriendsProfiles = await Promise.all(
          userWithFriends.map(async (followingUser) => {
            return await ctx.db
              .select()
              .from(users)
              .where(eq(users.id, followingUser.targetUser)); // change this to
          }),
        );

        return allFriendsProfiles;
      } catch (error) {
        throw new Error(error as string);
      }
    }),

  getUserDataWithTickets: protectedProcedure
    .query(async ({ ctx }) => {
      try {
        const userId = ctx.session.user.id;

        const userWithTickets = await ctx.db
          .select()
          .from(tickets)
          .where(eq(tickets.userId, userId));

        if (!userWithTickets) {
          throw new Error("No tickets found");
        }

        return userWithTickets;
      } catch (error) {
        throw new Error(error as string);
      }
    }),

  getUniqueTicket: protectedProcedure
    .input(
      z.object({
        ticketId: z.string().min(1),
      }),
    )
    .query(async ({ ctx, input }) => {
      try {
        const userId = ctx.session.user.id;

        const ticketData = await ctx.db
          .select()
          .from(tickets)
          .where(and(eq(tickets.id, input.ticketId), eq(tickets.userId, userId)));

        if (!ticketData) throw new Error("Ticket does not exist");

        return ticketData[0];
      } catch (error) {
        throw new Error(
          "There was a service error: " + (error as Error).message,
        );
      }
    }),

  deleteUniqueTicket: protectedProcedure
    .input(
      z.object({
        ticketId: z.string().min(1),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      try {
        const userId = ctx.session.user.id;

        return await ctx.db
          .delete(tickets)
          .where(and(eq(tickets.id, input.ticketId), eq(tickets.userId, userId)));
      } catch (error) {
        throw new Error(
          "There was a problem deleting ticket" + (error as Error).message,
        );
      }
    }),

  // updateUsersStripeData: publicProcedure
  //   .input(
  //     z.object({
  //       userId: z.string().min(1),
  //       stripeId: z.string().min(1),
  //       userName: z.string().min(1),
  //     }),
  //   )
  //   .mutation(async ({ ctx, input }) => {
  //     try {
  //       const user = await ctx.db
  //         .select()
  //         .from(users)
  //         .where(eq(users.id, input.userId));

  //       if (!user) throw new Error("User does not exist");

  //       await ctx.db.insert(stripeAccount).values({
  //         userId: input.userId,
  //         stripeId: input.stripeId,
  //         username: input.userName,
  //       });
  //     } catch (error) {
  //       throw new Error(error as string);
  //     }
  //   }),

  updateUsersSocialMedia: protectedProcedure
    .input(
      z.object({
        socialMedia: z.array(
          z.object({
            label: z.string(),
            value: z.string(),
          }),
        ),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      try {
        const userId = ctx.session.user.id;

        const currentUserWithSocialMedia = await ctx.db.query.users.findFirst({
          where: eq(users.id, userId),
          columns: {
            password: false,
          },
          with: {
            socialMediaTags: true,
          },
        });

        if (!currentUserWithSocialMedia)
          throw new Error("No user with such credentials");

        if (currentUserWithSocialMedia.socialMediaTags.length <= 0) {
          await Promise.all(
            input.socialMedia.map(
              async (tag: { value: string; label: string }) => {
                return await ctx.db.insert(socialTags).values({
                  userId: currentUserWithSocialMedia.id,
                  socialTag: tag.value,
                  type: tag.label,
                });
              },
            ),
          );
        } else if (currentUserWithSocialMedia.socialMediaTags.length > 0) {
          await Promise.all(
            input.socialMedia.map(
              async (tag: { value: string; label: string }) => {
                return await ctx.db
                  .update(socialTags)
                  .set({
                    userId: currentUserWithSocialMedia.id,
                    socialTag: tag.value,
                    type: tag.label,
                  })
                  .where(
                    and(
                      eq(socialTags.type, tag.label),
                      eq(socialTags.userId, currentUserWithSocialMedia.id),
                    ),
                  );
              },
            ),
          );
        }
      } catch (error) {
        throw new Error(error as string);
      }
    }),

  updateUsersGamerTags: protectedProcedure
    .input(
      z.object({
        gamerTags: z.array(
          z.object({
            label: z.string(),
            value: z.string(),
          }),
        ),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      try {
        const userId = ctx.session.user.id;

        const currentUserWithGamerTags = await ctx.db.query.users.findFirst({
          where: eq(users.id, userId),
          columns: {
            password: false,
          },
          with: {
            gamerTags: true,
          },
        });

        if (!currentUserWithGamerTags)
          throw new Error("No user with such credentials");

        if (currentUserWithGamerTags.gamerTags.length <= 0) {
          await Promise.all(
            input.gamerTags.map(
              async (tag: { value: string; label: string }) => {
                return await ctx.db.insert(gamerTags).values({
                  userId: currentUserWithGamerTags.id,
                  gamerTag: tag.value,
                  type: tag.label,
                });
              },
            ),
          );
        } else if (currentUserWithGamerTags.gamerTags.length > 0) {
          await Promise.all(
            input.gamerTags.map(
              async (tag: { value: string; label: string }) => {
                return await ctx.db
                  .update(gamerTags)
                  .set({
                    userId: currentUserWithGamerTags.id,
                    gamerTag: tag.value,
                    type: tag.label,
                  })
                  .where(
                    and(
                      eq(gamerTags.type, tag.label),
                      eq(gamerTags.userId, currentUserWithGamerTags.id),
                    ),
                  );
              },
            ),
          );
        }
      } catch (error) {
        throw new Error(error as string);
      }
    }),

  updateUsersUsername: protectedProcedure
    .input(
      z.object({
        newUserName: z
          .string()
          .trim()
          .min(3)
          .max(30)
          .regex(/^[a-zA-Z0-9_]+$/)
          .transform(normalizeUsername),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const [updatedUser] = await ctx.db
        .update(users)
        .set({
          username: input.newUserName,
          credits: sql`${users.credits} - 5`,
        })
        .where(
          and(
            eq(users.id, ctx.session.user.id),
            gte(users.credits, 5),
          ),
        )
        .returning({ id: users.id });
      if (!updatedUser) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "The account was not found or does not have enough credits.",
        });
      }
      return "Username updated";
    }),

  updateUsersEmail: protectedProcedure
    .input(
      z.object({
        newEmail: z.string().trim().email().max(255).transform(normalizeEmail),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await limitAuthRequests(
        ctx,
        "email-change",
        input.newEmail,
        3,
        60 * 60 * 1000,
      );
      const userId = ctx.session.user.id;
      const currentUser = await ctx.db.query.users.findFirst({
        where: eq(users.id, userId),
      });
      if (!currentUser) {
        throw new TRPCError({ code: "NOT_FOUND", message: "User not found." });
      }
      if (currentUser.email === input.newEmail) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "This is already the account email.",
        });
      }
      const existing = await ctx.db.query.users.findFirst({
        where: eq(users.email, input.newEmail),
        columns: { id: true },
      });
      if (existing) {
        throw new TRPCError({
          code: "CONFLICT",
          message: "This email address is already in use.",
        });
      }

      const tokenValue = randomBytes(32).toString("hex");
      await ctx.db.transaction(async (tx) => {
        await tx
          .update(authRecoveryTokens)
          .set({ consumedAt: new Date() })
          .where(
            and(
              eq(authRecoveryTokens.userId, userId),
              eq(authRecoveryTokens.purpose, "email_change"),
              isNull(authRecoveryTokens.consumedAt),
            ),
          );
        await tx.insert(authRecoveryTokens).values({
          tokenHash: hashToken(tokenValue),
          userId,
          purpose: "email_change",
          targetEmail: input.newEmail,
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        });
      });

      try {
        const { sentVerifyUserEmail } = await import(
          "@/app/api/auth/[...nextauth]/mailer"
        );
        await sentVerifyUserEmail(
          input.newEmail,
          `${currentUser.firstName ?? ""} ${currentUser.lastName ?? ""}`.trim(),
          `${env.REACT_APP_BASE_URL}/verify-email/${tokenValue}`,
        );
      } catch (error) {
        console.error("Email change verification delivery failed", error);
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message:
            "The verification email could not be sent. Please submit the email change request again.",
        });
      }
      return "A verification link has been sent to the new email address.";
    }),

  getLatest: publicProcedure.query(({ ctx }) => {
    return ctx.db.query.posts.findFirst({
      orderBy: (posts, { desc }) => [desc(posts.createdAt)],
    });
  }),

  removeFriend: publicProcedure
    .input(
      z.object({
        email: z.string().min(1),
        id: z.string().min(1),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      try {
        const userExist = await ctx.db
          .select()
          .from(users)
          .where(eq(users.email, input.email));

        if (!userExist) throw new Error("User does not exist");

        const friendRemoved = ctx.db
          .delete(followsTables)
          .where(
            eq(followsTables.targetUser, userExist[0].id)
          );

        return friendRemoved;
      } catch (error) {
        throw new Error(error as string);
      }
    }),
});

/*

// create a user
const user = await db.insert(users).values({
  name: 'Nilu',
  email: 'nilu@prisma.io',
})

// update a user
const user = await db
  .update(users)
  .set({ name: 'Another Nilu' })
  .where(eq(users.email, 'nilu@prisma.io'))
  .returning()

// delete a user
const deletedUser = await db
  .delete(users)
  .where(eq(users.email, 'nilu@prisma.io'))
  .returning()

  // case sensitive filter
const posts = await db
  .select()
  .from(posts)
  .where(like(posts.title, 'Hello World'))

// case insensitive filter
const posts = await db
  .select()
  .from(posts)
  .where(ilike(posts.title, 'Hello World'))

  // contains
  const posts = await db
  .select()
  .from(posts)
  .where(ilike(posts.title, '%Hello World%'))

  // starts with
  const posts = await db
  .select()
  .from(posts)
  .where(ilike(posts.title, 'Hello World%'))

  // ends with
  const posts = await db
  .select()
  .from(posts)
  .where(ilike(posts.title, '%Hello World'))

  // limit-offset pagination (cursor-based not currently possible)
  const postPage = await db
  .select()
  .from(users)
  .where(ilike(posts.title, 'Hello World%'))
  .limit(3)
  .offset(6)
  */
