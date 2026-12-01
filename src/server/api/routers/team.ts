import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { createTRPCRouter, protectedProcedure, publicProcedure } from "../trpc";
import {
  notificationsTable,
  teamMembersTable,
  teamRecordTable,
  teams,
  users,
} from "@/server/db/schema";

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
        throw new Error("Team not found");
      }

      // Get members separately
      const members = await ctx.db.query.teamMembersTable.findMany({
        where: eq(teamMembersTable.teamId, userId),
      });

      // Get record separately
      const record = await ctx.db.query.teamRecordTable.findFirst({
        where: eq(teamRecordTable.teamId, userId),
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
        invitedBy: z.string().min(1),
        invitedByUserName: z.string().min(1),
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
          from: input.invitedBy,
          isRead: false,
          type: "team-invite",
          id: crypto.randomUUID(),
          userName: input.invitedByUserName,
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
