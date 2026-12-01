import { z } from "zod";
import { eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { createTRPCRouter, protectedProcedure } from "../trpc";
import {
  moneyMatch,
  matches,
  nonCashMatch,
  teamMembersTable,
  teamRecordTable,
  teams,
  teamsToMatches,
} from "@/server/db/schema";

export const createRouter = createTRPCRouter({
  createTeam: protectedProcedure
    .input(
      z.object({
        gameId: z.string().min(1),
        teamName: z.string().min(1),
        gameText: z.string().min(1),
        teamCategory: z.string().min(1),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.session?.user.id;
      const userName = ctx.session?.user.username;

      await ctx.db.transaction(async (tx) => {
        const teamRandomId = crypto.randomUUID();

        // create the team
        await tx.insert(teams).values({
          teamCategory: input.teamCategory,
          userId: userId,
          gameId: input.gameId,
          gameTitle: input.gameText,
          team_name: input.teamName,
          id: teamRandomId,
        });

        // creat user to the team Members table
        // this allows me to get multiple teams user is part of
        await tx.insert(teamMembersTable).values({
          teamId: teamRandomId,
          userId: userId,
          game: input.gameText,
          teamName: input.teamName,
          role: "owner",
          userName: userName,
        });

        await tx.insert(teamRecordTable).values({
          teamId: teamRandomId,
        });

        return true;
      });
    }),

  createMoneyMatch: protectedProcedure
    .input(
      z.object({
        teamId: z.string().min(1),
        matchTitle: z.string().min(1),
        teamSize: z.string().min(1),
        matchEntry: z.number().min(0),
        startTime: z.string().min(1),
        rules: z.array(z.record(z.string())),
        platforms: z.array(z.string()),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const team = await ctx.db.query.teams.findFirst({
        where: eq(teams.id, input.teamId),
      });
      if (!team) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Team not found" });
      }
      if (team.userId !== ctx.session.user.id) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Only the team owner can create a match for this team.",
        });
      }
      if (!Number.isFinite(Date.parse(input.startTime)) || Date.parse(input.startTime) <= Date.now()) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Match start time must be in the future.",
        });
      }

      const matchId = crypto.randomUUID();
      const sharedMatch = {
        matchId,
        teamName: team.team_name,
        createdBy: ctx.session.user.username ?? "",
        creatorTeamId: team.id,
        matchName: input.matchTitle,
        matchType: team.teamCategory,
        teamSize: input.teamSize,
        startTime: input.startTime,
        rules: input.rules,
        gameTitle: team.gameTitle,
        platform: input.platforms,
      };

      return ctx.db.transaction(async (tx) => {
        if (input.matchEntry === 0) {
          await tx.insert(nonCashMatch).values(sharedMatch);
          await tx.insert(matches).values({
            id: matchId,
            teamId: team.id,
            nonCashMatchId: matchId,
          });
        } else {
          await tx.insert(moneyMatch).values({
            ...sharedMatch,
            matchEntry: input.matchEntry,
          });
          await tx.insert(matches).values({
            id: matchId,
            teamId: team.id,
            moneyMatchId: matchId,
          });
        }

        await tx.insert(teamsToMatches).values({
          match_id: matchId,
          team_id: team.id,
        });

        return { matchId };
      });
    }),
});
