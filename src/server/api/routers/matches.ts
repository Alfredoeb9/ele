import { z } from "zod";
import {
  and,
  eq,
  gt,
  isNull,
  lt,
  sql,
  type SQLWrapper,
} from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import {
  createTRPCRouter,
  protectedProcedure,
  publicProcedure,
} from "@/server/api/trpc";
import {
  type TournamentType,
  matches,
  moneyMatch,
  nonCashMatch,
  posts,
  teams,
  teamsToMatches,
  tournamentTeamsEnrolled,
  tournaments,
  tournamentsToTeams,
} from "@/server/db/schema";

export const matchRouter = createTRPCRouter({
  create: protectedProcedure
    .input(
      z.object({
        name: z.string().min(1),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await ctx.db.insert(posts).values({
        name: input.name,
        createdById: ctx.session.user?.id,
      });
    }),

  getAllTournaments: publicProcedure
  .input(z.void())
  .query(({ ctx }) => {
    return ctx.db
      .select()
      .from(tournaments)
      .where(gt(tournaments.start_time, new Date().toISOString().slice(0, -8)));
  }),

  getAllMoneyMatches: publicProcedure
  .input(z.void())
  .query(async ({ ctx }) => {
    return await ctx.db
      .select()
      .from(moneyMatch)
      .where(gt(moneyMatch.startTime, new Date().toISOString().slice(0, -8)));
  }),

  getAllNonMoneyMatches: publicProcedure
  .input(z.void())
  .query(async ({ ctx }) => {
    return await ctx.db
      .select()
      .from(nonCashMatch)
      .where(gt(nonCashMatch.startTime, new Date().toISOString().slice(0, -8)));
  }),

  getSingleTournament: publicProcedure
    .input(z.object({ id: z.string().min(1) }))
    .query(async ({ ctx, input }) => {
      try {
        const tournament = await ctx.db
          .select()
          .from(tournaments)
          .where(eq(tournaments.id, input.id));

        if (tournament.length <= 0)
          throw new Error(
            "Tournament was not found, please try again or create a support ticket.",
          );

        if (!tournament)
          throw new Error(
            "Tournament was not found, please try again or create a support ticket.",
          );

        return tournament;
      } catch (error) {
        throw new Error(error as string);
      }
    }),

  getSingleMoneyMatch: publicProcedure
    .input(
      z.object({
        matchId: z.string().min(1),
      }),
    )
    .query(async ({ ctx, input }) => {
      try {
        const moneyMatchData = await ctx.db
          .select()
          .from(moneyMatch)
          .where(eq(moneyMatch.matchId, input.matchId));

        if (moneyMatchData.length <= 0)
          throw new Error(
            "Money Match was not found, please try again or create a support ticket.",
          );

        if (!moneyMatchData)
          throw new Error(
            "Money Match was not found, please try again or create a support ticket.",
          );

        return moneyMatchData;
      } catch (error) {
        throw new Error(error as string);
      }
    }),

  getSingleMatch: publicProcedure
    .input(
      z.object({
        matchId: z.string().min(1),
      }),
    )
    .query(async ({ ctx, input }) => {
      try {
        const matchData = await ctx.db
          .select()
          .from(nonCashMatch)
          .where(eq(nonCashMatch.matchId, input.matchId));

        if (matchData.length <= 0)
          throw new Error(
            "Money Match was not found, please try again or create a support ticket.",
          );

        if (!matchData)
          throw new Error(
            "Money Match was not found, please try again or create a support ticket.",
          );

        return matchData;
      } catch (error) {
        throw new Error(error as string);
      }
    }),

  getMatchToEnroll: publicProcedure
    .input(z.object({ matchId: z.string().min(1) }))
    .query(async ({ ctx, input }) => {
      const paid = await ctx.db.query.moneyMatch.findFirst({
        where: eq(moneyMatch.matchId, input.matchId),
      });
      if (paid) {
        return {
          matchId: paid.matchId,
          gameTitle: paid.gameTitle,
          matchType: paid.matchType,
          createdBy: paid.createdBy,
          matchName: paid.matchName,
          matchEntry: paid.matchEntry,
          startTime: paid.startTime,
          rules: paid.rules,
          teamSize: paid.teamSize,
          creatorTeamId: paid.creatorTeamId,
        };
      }

      const free = await ctx.db.query.nonCashMatch.findFirst({
        where: eq(nonCashMatch.matchId, input.matchId),
      });
      if (!free) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Match not found" });
      }

      return {
        matchId: free.matchId,
        gameTitle: free.gameTitle,
        matchType: free.matchType,
        createdBy: free.createdBy,
        matchName: free.matchName,
        matchEntry: 0,
        startTime: free.startTime,
        rules: free.rules,
        teamSize: free.teamSize,
        creatorTeamId: free.creatorTeamId,
      };
    }),

  // getSingle: publicProcedure.query(({ ctx }) => {
  //   return ctx.db.query.tournaments.findFirst({
  //     where: (tournament, { desc }) => [desc(tournament.id)],
  //   });
  // }),

  // getLatest: publicProcedure.query(({ ctx }) => {
  //   return ctx.db.query.posts.findFirst({
  //     orderBy: (posts, { desc }) => [desc(posts.createdAt)],
  //   });
  // }),

  // Make this into the money match query
  getLatestUsersMatches: publicProcedure
    .input(
      z.object({
        tournamentId: z.any(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const data: TournamentType[] | PromiseLike<[]> = [];

      input.tournamentId.map(async (id: { id: string | SQLWrapper }) => {
        const tourneyMatches = ctx.db.query.tournaments.findMany({
          where: eq(tournaments.id, id.id),
        });
        return data.push(...(await tourneyMatches));
      });

      return data;
    }),

  getSecretMessage: protectedProcedure.query(() => {
    return "you can now see this secret message!";
  }),

  enrollTeamToMoneyMatch: protectedProcedure
    .input(
      z.object({
        matchId: z.string().min(1),
        acceptingTeamId: z.string().min(1),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await ctx.db.transaction(async (tx) => {
        const [team, matchRecord] = await Promise.all([
          tx.query.teams.findFirst({
            where: eq(teams.id, input.acceptingTeamId),
          }),
          tx.query.matches.findFirst({
            where: eq(matches.id, input.matchId),
          }),
        ]);
        if (!team) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Team not found" });
        }
        if (team.userId !== ctx.session.user.id) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Only the team owner can accept a match.",
          });
        }
        if (!matchRecord?.teamId) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Match not found" });
        }
        const [creatorTeam, creatorAssociation] = await Promise.all([
          tx.query.teams.findFirst({
            where: eq(teams.id, matchRecord.teamId),
          }),
          tx.query.teamsToMatches.findFirst({
            where: and(
              eq(teamsToMatches.match_id, input.matchId),
              eq(teamsToMatches.team_id, matchRecord.teamId),
            ),
          }),
        ]);
        if (!creatorTeam || !creatorAssociation) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Match creator team is unavailable.",
          });
        }
        if (matchRecord.teamId === team.id) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "A team cannot accept its own match.",
          });
        }

        const [paid, free] = await Promise.all([
          tx.query.moneyMatch.findFirst({
            where: eq(moneyMatch.matchId, input.matchId),
          }),
          tx.query.nonCashMatch.findFirst({
            where: eq(nonCashMatch.matchId, input.matchId),
          }),
        ]);
        const match = paid ?? free;
        if (!match || match.creatorTeamId !== matchRecord.teamId) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Match creator data is unavailable.",
          });
        }
        if (paid && paid.matchEntry > 0) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Paid match acceptance is disabled until payment and settlement are supported.",
          });
        }
        if (new Date(match.startTime).getTime() <= Date.now()) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: "This match is no longer accepting teams.",
          });
        }
        if (
          team.gameTitle.toLowerCase() !== match.gameTitle.toLowerCase() ||
          team.teamCategory.toLowerCase() !== match.matchType.toLowerCase() ||
          creatorTeam.gameTitle.toLowerCase() !== match.gameTitle.toLowerCase() ||
          creatorTeam.teamCategory.toLowerCase() !== match.matchType.toLowerCase()
        ) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Team game and category must match the match.",
          });
        }

        const [claimed] = await tx
          .update(matches)
          .set({ acceptingTeamId: team.id })
          .where(
            and(
              eq(matches.id, input.matchId),
              eq(matches.teamId, matchRecord.teamId),
              isNull(matches.acceptingTeamId),
            ),
          )
          .returning({ id: matches.id });
        if (!claimed) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "This match has already been accepted or closed.",
          });
        }

        await tx.insert(teamsToMatches).values({
          match_id: input.matchId,
          team_id: team.id,
        });
      });

      return { accepted: true };
    }),

  enrollTeamToTournament: protectedProcedure
    .input(
      z.object({
        tournamentId: z.string().min(1),
        teamId: z.string().min(1),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await ctx.db.transaction(async (tx) => {
        const [tournament, team] = await Promise.all([
          tx.query.tournaments.findFirst({
            where: eq(tournaments.id, input.tournamentId),
          }),
          tx.query.teams.findFirst({
            where: eq(teams.id, input.teamId),
          }),
        ]);
        if (!tournament) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Tournament not found.",
          });
        }
        if (!team) {
          throw new TRPCError({ code: "NOT_FOUND", message: "Team not found." });
        }
        if (team.userId !== ctx.session.user.id) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Only the team owner can enroll this team.",
          });
        }
        if (
          new Date(tournament.start_time ?? 0).getTime() <= Date.now()
        ) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: "Tournament enrollment is closed.",
          });
        }
        if (
          team.gameTitle.toLowerCase() !== tournament.game.toLowerCase() ||
          (tournament.category &&
            team.teamCategory.toLowerCase() !== tournament.category.toLowerCase())
        ) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Team game and category do not match this tournament.",
          });
        }

        const capacityCondition =
          tournament.max_teams && tournament.max_teams > 0
            ? lt(
                sql`coalesce(${tournaments.enrolled}, 0)`,
                tournament.max_teams,
              )
            : undefined;
        const [updatedTournament] = await tx
          .update(tournaments)
          .set({ enrolled: sql`coalesce(${tournaments.enrolled}, 0) + 1` })
          .where(
            and(
              eq(tournaments.id, tournament.id),
              ...(capacityCondition ? [capacityCondition] : []),
            ),
          )
          .returning({ id: tournaments.id });
        if (!updatedTournament) {
          throw new TRPCError({
            code: "CONFLICT",
            message: "Tournament is closed or full.",
          });
        }

        await tx.insert(tournamentTeamsEnrolled).values({
          tournamentId: tournament.id,
          teamId: team.id,
          teamName: team.team_name,
        });
        await tx.insert(tournamentsToTeams).values({
          tournament_id: tournament.id,
          team_id: team.id,
        });
      });

      return { enrolled: true };
    }),

  getEnrolledTeams: publicProcedure
    .input(
      z.object({
        tournamentId: z.string().min(1),
      }),
    )
    .query(async ({ ctx, input }) => {
      return await ctx.db
        .select()
        .from(tournamentTeamsEnrolled)
        .where(eq(tournamentTeamsEnrolled.tournamentId, input.tournamentId));
    }),
});
