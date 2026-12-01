import { z } from "zod";
import { createTRPCRouter, protectedProcedure } from "../trpc";
import {
  moneyMatch,
  teamMembersTable,
  teamRecordTable,
  teams,
  tickets,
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
      const userEmail = ctx.session?.user.email!;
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
          userId: userEmail,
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
        gameTitle: z.string().min(1),
        matchTitle: z.string().min(1),
        teamName: z.string().min(1),
        teamCategory: z.string().min(1),
        teamSize: z.string().min(1),
        matchEntry: z.number().min(1),
        startTime: z.string().min(1),
        rules: z.array(z.any()),
        platforms: z.array(z.string()),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const [createdMatch] = await ctx.db
        .insert(moneyMatch)
        .values({
          matchId: crypto.randomUUID(),
          teamName: input.teamName,
          createdBy: ctx.session.user.username,
          matchName: input.matchTitle,
          matchType: input.teamCategory,
          matchEntry: input.matchEntry,
          teamSize: input.teamSize,
          startTime: input.startTime,
          rules: input.rules,
          gameTitle: input.gameTitle,
          platform: input.platforms,
        })
        .returning();

      return createdMatch;
  }),
});
