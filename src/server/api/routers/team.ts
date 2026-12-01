import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { createTRPCRouter, protectedProcedure } from "../trpc";
import {
  notificationsTable,
  teamMembersTable,
  teamRecordTable,
  teams,
  users,
} from "@/server/db/schema";

export const teamRouter = createTRPCRouter({
  getSingleTeam: protectedProcedure
    .input(z.object({ teamId: z.string().min(1) }))
    .query(async ({ ctx, input }) => {
      const team = await ctx.db.query.teams.findFirst({
        where: eq(teams.id, input.teamId),
      });

      if (!team) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Team not found" });
      }

      const members = await ctx.db.query.teamMembersTable.findMany({
        where: eq(teamMembersTable.teamId, input.teamId),
      });
      const record = await ctx.db.query.teamRecordTable.findFirst({
        where: eq(teamRecordTable.teamId, input.teamId),
      });

      return { ...team, members, record };
    }),

  leaveTeam: protectedProcedure
    .input(z.object({ teamId: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      const team = await ctx.db.query.teams.findFirst({
        where: eq(teams.id, input.teamId),
        columns: { userId: true },
      });

      if (!team) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Team not found" });
      }
      if (team.userId === ctx.session.user.id) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "The team owner must disband the team.",
        });
      }

      await ctx.db
        .delete(teamMembersTable)
        .where(
          and(
            eq(teamMembersTable.teamId, input.teamId),
            eq(teamMembersTable.userId, ctx.session.user.id),
          ),
        );

      return "User has left team";
    }),

  sendTeamInvite: protectedProcedure
    .input(
      z.object({
        inviteeUserName: z.string().trim().min(1).max(255),
        teamId: z.string().min(1),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      return ctx.db.transaction(async (tx) => {
        const team = await tx.query.teams.findFirst({
          where: eq(teams.id, input.teamId),
        });
        if (!team) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Team not found" });
        }

        const senderMembership = await tx.query.teamMembersTable.findFirst({
          where: and(
            eq(teamMembersTable.teamId, team.id),
            eq(teamMembersTable.userId, ctx.session.user.id),
          ),
          columns: { role: true },
        });
        if (
          team.userId !== ctx.session.user.id &&
          senderMembership?.role !== "admin"
        ) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Only team owners and admins can invite members.",
          });
        }

        const invitee = await tx.query.users.findFirst({
          where: eq(users.username, input.inviteeUserName.toLowerCase()),
          columns: { id: true, username: true },
        });
        if (!invitee) {
          throw new TRPCError({ code: "NOT_FOUND", message: "No user found" });
        }
        if (invitee.id === ctx.session.user.id) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "You cannot invite yourself.",
          });
        }

        const member = await tx.query.teamMembersTable.findFirst({
          where: and(
            eq(teamMembersTable.teamId, team.id),
            eq(teamMembersTable.userId, invitee.id),
          ),
        });
        if (member) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "User is already on this team.",
          });
        }

        const pendingInvite = await tx.query.notificationsTable.findFirst({
          where: and(
            eq(notificationsTable.userId, invitee.id),
            eq(notificationsTable.type, "team-invite"),
            eq(notificationsTable.resourceId, team.id),
          ),
        });
        if (
          pendingInvite?.expiresAt &&
          pendingInvite.expiresAt.getTime() > Date.now()
        ) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "A team invitation is already pending.",
          });
        }
        if (pendingInvite) {
          await tx
            .delete(notificationsTable)
            .where(eq(notificationsTable.id, pendingInvite.id));
        }

        return tx.insert(notificationsTable).values({
          id: crypto.randomUUID(),
          userId: invitee.id,
          from: ctx.session.user.id,
          isRead: false,
          type: "team-invite",
          userName: ctx.session.user.username ?? "",
          resourceId: team.id,
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
          metaData: {
            teamName: team.team_name,
            game: team.gameTitle,
            teamId: team.id,
          },
        });
      });
    }),

  disbandTeam: protectedProcedure
    .input(z.object({ teamId: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => {
      await ctx.db.transaction(async (tx) => {
        const team = await tx.query.teams.findFirst({
          where: eq(teams.id, input.teamId),
          columns: { userId: true },
        });
        if (!team) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Team not found" });
        }
        if (team.userId !== ctx.session.user.id) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Only the team owner can disband the team.",
          });
        }

        await tx
          .delete(notificationsTable)
          .where(eq(notificationsTable.resourceId, input.teamId));
        await tx
          .delete(teamMembersTable)
          .where(eq(teamMembersTable.teamId, input.teamId));
        await tx
          .delete(teamRecordTable)
          .where(eq(teamRecordTable.teamId, input.teamId));
        await tx.delete(teams).where(eq(teams.id, input.teamId));
      });

      return "team has been deleted";
    }),
});
