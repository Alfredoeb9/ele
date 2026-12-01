import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { createTRPCRouter, protectedProcedure } from "../trpc";
import {
  notificationsTable,
  teamMembersTable,
  teamRecordTable,
  teams,
  users,
} from "@/server/db/schema";
import { TRPCError } from "@trpc/server";

export const teamRouter = createTRPCRouter({
  getSingleTeam: protectedProcedure
    .input(
      z.object({
        teamId: z.string().min(1),
      }),
    )
    .query(async ({ ctx, input }) => {
      const userId = ctx.session.user.id;
      // Get the team
      const team = await ctx.db.query.teams.findFirst({
        where: eq(teams.id, input.teamId),
      });

      if (!team) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Team not found",
        });
      }

      // Get members separately
      const members = await ctx.db.query.teamMembersTable.findMany({
        where: eq(teamMembersTable.teamId, input.teamId),
      });

      // Get record separately
      const record = await ctx.db.query.teamRecordTable.findFirst({
        where: eq(teamRecordTable.teamId, input.teamId),
      });

      return {
        ...team,
        members,
        record,
      };
    }),

  leaveTeam: protectedProcedure
    .input(
      z.object({
        teamId: z.string().min(1),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      try {
        await ctx.db
          .delete(teamMembersTable)
          .where(
            and(
              eq(teamMembersTable.teamId, input.teamId),
              eq(teamMembersTable.userId, ctx.session?.user.email!),
            ),
          );

        return "User has left team";
      } catch (error) {
        throw new Error(error as string);
      }
    }),

  sendTeamInvite: protectedProcedure
    .input(
      z.object({
        inviteeUserName: z.string().min(1),
        teamName: z.string().min(1),
        teamId: z.string().min(1),
        game: z.string().min(1),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      try {
        // grab all users friends
        // const following = await ctx.db.query.followsTables.findMany({
        //   where: eq(users.username, input.username)
        // })

        // check if user is already a friend
        // const isFriend = await ctx.db.query.followsTables.findFirst({
        //   where: eq(followsTables.targetUser, input.userName)
        // })

        const isUserActive = await ctx.db
          .select()
          .from(users)
          .where(eq(users.username, input.inviteeUserName));

        if (isUserActive.length <= 0) throw new Error("No user found");

        const sentTeamInvite = await ctx.db.insert(notificationsTable).values({
          userId: isUserActive[0].id, // target
          from: ctx.session.user.id,
          isRead: false,
          type: "team-invite",
          id: crypto.randomUUID(),
          userName: ctx.session.user.username,
          metaData: {
            teamName: input.teamName,
            game: input.game,
            teamId: input.teamId,
          },
        });

        return sentTeamInvite;
      } catch (error) {
        throw new Error(error as string);
      }
    }),

  disbandTeam: protectedProcedure
    .input(
      z.object({
        teamId: z.string().min(1),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await ctx.db.transaction(async (tx) => {
        try {
          await tx
            .delete(teamMembersTable)
            .where(eq(teamMembersTable.teamId, input.teamId));
          await tx.delete(teams).where(eq(teams.id, input.teamId));
          await tx
            .delete(teamRecordTable)
            .where(eq(teamRecordTable.teamId, input.teamId));

          return "team has been deleted";
        } catch (error) {
          throw new Error(error as string);
        }
      });
    }),
});
