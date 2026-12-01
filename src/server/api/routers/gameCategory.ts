import { z } from "zod";
import { desc, gte, eq, and, sql } from "drizzle-orm";
import { createTRPCRouter, publicProcedure } from "../trpc";
import { gameCategory, moneyMatch, tournaments, nonCashMatch } from "@/server/db/schema";
import { TRPCError } from "@trpc/server";

export const gameCategoryRouter = createTRPCRouter({
  getAllGames: publicProcedure.query(async ({ ctx }) => {
    try {
      return await ctx.db.select().from(gameCategory);
    } catch (error) {
      throw new Error(error as string);
    }
  }),

  getOnlyGames: publicProcedure.query(async ({ ctx }) => {
    const games = await ctx.db.select().from(gameCategory);

    if (games.length <= 0)
      throw new Error("Error occurred, please reach out to support");

    return games;
  }),

  getSingleGame: publicProcedure
    .input(
      z.object({
        gameName: z.string().trim().min(1)
          .transform((value) => value.replaceAll("-", " ")),
      }),
    )
    .query(async ({ ctx, input }) => {
        try {

          const [game] = await ctx.db
            .select()
            .from(gameCategory)
            .where(
              sql`lower(${gameCategory.game}) = ${input.gameName.toLowerCase()}`,
            )
            .limit(1);

          if (!game) {
            throw new TRPCError({
              code: "NOT_FOUND",
              message: "Please select a supported game",
            });
          }

          const currentDateTime = new Date().toISOString().slice(0, 16)
          const [tournamentsData, moneyMatchesData, nonCashMatchesData] = await Promise.all([
            ctx.db.select().from(tournaments)
              .where(and(gte(tournaments.start_time, currentDateTime), eq(tournaments.game, game.game))),
            ctx.db.select().from(moneyMatch)
              .where(and(gte(moneyMatch.startTime, currentDateTime), eq(moneyMatch.gameTitle, game.game)))
              .orderBy(desc(moneyMatch.createdAt)),
            ctx.db.select().from(nonCashMatch)
              .where(and(gte(nonCashMatch.startTime, currentDateTime), eq(nonCashMatch.gameTitle, game.game)))
              .orderBy(desc(nonCashMatch.createdAt)),
          ]);

          return {
            game: game,                   
            tournaments: tournamentsData,  
            moneyMatches: moneyMatchesData,
            nonCashMatches: nonCashMatchesData,
          };
        } catch (error) {
          if (error instanceof TRPCError) {
            throw error;
          }

          console.error("Failed to fetch game", error);

          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: "Failed to fetch game",
            cause: error,
          });
        }
    }),

    getGameWithMatches: publicProcedure
    .input(z.object({ gameId: z.string() }))
    .query(async ({ ctx, input }) => {
      try {
        const game = await ctx.db.query.gameCategory.findFirst({
          where: eq(gameCategory.id, input.gameId),
        });

        if (!game) {
          throw new Error("Game not found");
        }

        // Get all related matches separately
        const [tournamentsData, moneyMatchesData, nonCashMatchesData] = await Promise.all([
          ctx.db.select().from(tournaments).where(eq(tournaments.game, game.game)),
          ctx.db.select().from(moneyMatch).where(eq(moneyMatch.gameTitle, game.game)),
          ctx.db.select().from(nonCashMatch).where(eq(nonCashMatch.gameTitle, game.game)),
        ]);

        return {
          game,
          tournaments: tournamentsData,
          moneyMatches: moneyMatchesData,
          nonCashMatches: nonCashMatchesData,
        };
      } catch (error) {
        throw new Error(error as string);
      }
    }),
});