import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { createClient } from "@libsql/client";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import * as schema from "../src/server/db/schema";

const fakeEnvironment: Record<string, string> = {
  DATABASE_URL: "file:server-hardening-test.db",
  NEXTAUTH_URL: "http://localhost:3000",
  REACT_APP_BASE_URL: "http://localhost:3000",
  EMAIL_SERVER: "localhost",
  EMAIL_FROM: "test@example.com",
  JWT_SECRET: "test-secret",
  JWT_EXPIRATION_MINUTES: "15",
  EMAIL_PWD: "test-password",
  STRIPE_BASE_API: "http://localhost",
  STRIPE_API_KEY: "test",
  STRIPE_PLATFORM_ACCOUNT_ID: "test",
  PRICE_ID_25: "test",
  PRICE_ID_50: "test",
  PRICE_ID_100: "test",
  PRICE_ID_250: "test",
  SUB_PRICE_ID_PRICE: "test",
  STRIPE_SECRET_KEY: "test",
  STRIPE_WEBHOOK_SECRET: "test",
  AUTH_TOKEN: "test",
  ADD_CASH_5: "test",
  ADD_CASH_10: "test",
  ADD_CASH_15: "test",
  ADD_CASH_25: "test",
  ADD_CASH_50: "test",
  ADD_CASH_75: "test",
  ADD_CASH_100: "test",
  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "test",
  NEXT_PUBLIC_WS_URL: "ws://localhost:3001",
  NODE_ENV: "test",
};

Object.assign(process.env, fakeEnvironment);

const DDL = [
  `CREATE TABLE ele_user (
    id text PRIMARY KEY NOT NULL, username text, firstName text, lastName text,
    password text NOT NULL, isVerified integer DEFAULT 0, isAdmin text, role text,
    profile_views integer DEFAULT 0, email text NOT NULL, credits integer DEFAULT 15,
    team_id text, emailVerified integer, image text
  )`,
  `CREATE TABLE ele_team (
    id text PRIMARY KEY NOT NULL, user_id text NOT NULL, game_id text NOT NULL,
    game_title text NOT NULL, team_name text NOT NULL, team_category text NOT NULL,
    created_at integer NOT NULL DEFAULT (strftime('%s', 'now')), updated_at integer
  )`,
  `CREATE TABLE ele_team_members (
    user_id text NOT NULL, user_name text NOT NULL, team_id text NOT NULL,
    game text NOT NULL, team_name text NOT NULL, role text NOT NULL,
    inviteId text, created_at integer NOT NULL DEFAULT (strftime('%s', 'now')), updated_at integer,
    PRIMARY KEY (user_id, team_id)
  )`,
  `CREATE TABLE ele_team_record (
    team_id text PRIMARY KEY NOT NULL, team_name text NOT NULL,
    wins integer, losses integer, match_type text
  )`,
  `CREATE TABLE ele_notifications (
    id text PRIMARY KEY NOT NULL, user_id text NOT NULL, user_name text NOT NULL,
    type text NOT NULL, "from" text NOT NULL, resource_id text,
    is_read integer DEFAULT 0, meta_data text, expires_at integer
  )`,
  `CREATE TABLE ele_matches (
    id text PRIMARY KEY NOT NULL, team_id text, non_cash_match_id text,
    money_match_id text, accepting_team_id text
  )`,
  `CREATE TABLE ele_teams_matches (
    team_id text NOT NULL, match_id text NOT NULL,
    PRIMARY KEY (team_id, match_id)
  )`,
  `CREATE TABLE ele_money_match (
    match_id text PRIMARY KEY NOT NULL, game_title text NOT NULL,
    team_name text NOT NULL, created_by text NOT NULL, creator_team_id text,
    platforms text NOT NULL, match_name text NOT NULL, match_type text NOT NULL,
    entry integer NOT NULL, team_size text NOT NULL, start_time text NOT NULL,
    rules text NOT NULL, created_at integer, updated_at integer
  )`,
  `CREATE TABLE ele_non_cash_match (
    match_id text PRIMARY KEY NOT NULL, game_title text NOT NULL,
    team_name text NOT NULL, created_by text NOT NULL, creator_team_id text,
    platforms text NOT NULL, match_name text NOT NULL, match_type text NOT NULL,
    team_size text NOT NULL, start_time text NOT NULL, rules text NOT NULL,
    created_at integer, updated_at integer
  )`,
  `CREATE TABLE ele_tournaments (
    id text PRIMARY KEY NOT NULL, name text NOT NULL, game text NOT NULL,
    prize integer NOT NULL DEFAULT 0, category text, tournament_type text NOT NULL,
    platform text NOT NULL, entry text NOT NULL, team_size text NOT NULL,
    max_teams integer DEFAULT 0, enrolled integer DEFAULT 0, start_time text,
    rules text NOT NULL, created_by text NOT NULL
  )`,
  `CREATE TABLE ele_tournament_teams_enrolled (
    tournament_id text NOT NULL, team_id text NOT NULL, team_name text NOT NULL,
    created_at integer NOT NULL, updated_at integer,
    PRIMARY KEY (tournament_id, team_id)
  )`,
  `CREATE TABLE ele_tournaments_teams (
    tournament_id text NOT NULL, team_id text NOT NULL,
    PRIMARY KEY (tournament_id, team_id)
  )`,
  `CREATE TABLE ele_auth_recovery_tokens (
    token_hash text PRIMARY KEY NOT NULL, user_id text NOT NULL,
    purpose text NOT NULL, target_email text, expires_at integer NOT NULL,
    created_at integer NOT NULL DEFAULT (strftime('%s', 'now')), consumed_at integer
  )`,
  `CREATE TABLE ele_auth_request_limits (
    "key" text PRIMARY KEY NOT NULL, window_started_at integer NOT NULL,
    request_count integer NOT NULL
  )`,
];

test("team, match, tournament, and account actions enforce server rules", async () => {
  const [{ teamRouter }, { matchRouter }, { userRouter }] = await Promise.all([
    import("../src/server/api/routers/team"),
    import("../src/server/api/routers/matches"),
    import("../src/server/api/routers/user"),
  ]);
  const client = createClient({ url: "file::memory:?cache=shared" });
  const db = drizzle(client, { schema });
  try {
    for (const statement of DDL) await client.execute(statement);

    const now = new Date();
    const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const userRows = [
      { id: "owner", username: "owner", email: "owner@example.test", password: "old" },
      { id: "member", username: "member", email: "member@example.test", password: "old" },
      { id: "invitee", username: "invitee", email: "invitee@example.test", password: "old" },
      { id: "other", username: "other", email: "other@example.test", password: "old" },
      { id: "owner-2", username: "owner2", email: "owner2@example.test", password: "old" },
    ];
    await db.insert(schema.users).values(userRows);

    const teamRows = [
      { id: "team-owner", userId: "owner", gameId: "fortnite", gameTitle: "fortnite", team_name: "Owner Team", teamCategory: "duos", createdAt: now },
      { id: "team-member", userId: "owner", gameId: "fortnite", gameTitle: "fortnite", team_name: "Member Team", teamCategory: "duos", createdAt: now },
      { id: "team-acceptor", userId: "owner-2", gameId: "fortnite", gameTitle: "fortnite", team_name: "Acceptor", teamCategory: "duos", createdAt: now },
      { id: "team-racer-1", userId: "owner", gameId: "fortnite", gameTitle: "fortnite", team_name: "Racer One", teamCategory: "duos", createdAt: now },
      { id: "team-racer-2", userId: "owner-2", gameId: "fortnite", gameTitle: "fortnite", team_name: "Racer Two", teamCategory: "duos", createdAt: now },
    ];
    await db.insert(schema.teams).values(teamRows);
    await db.insert(schema.teamMembersTable).values([
      { userId: "owner", userName: "owner", teamId: "team-owner", game: "fortnite", teamName: "Owner Team", role: "owner" },
      { userId: "member", userName: "member", teamId: "team-owner", game: "fortnite", teamName: "Owner Team", role: "member" },
      { userId: "other", userName: "other", teamId: "team-owner", game: "fortnite", teamName: "Owner Team", role: "admin" },
      { userId: "owner", userName: "owner", teamId: "team-member", game: "fortnite", teamName: "Member Team", role: "owner" },
    ]);

    const session = (id: string, username: string) => ({
      id,
      username,
      email: `${username}@example.test`,
      name: username,
      firstName: username,
      lastName: "Test",
      role: "user",
    });
    const callerFor = (id: string, username: string) => ({
      team: teamRouter.createCaller({
        db,
        session: session(id, username),
        clientIp: "127.0.0.1",
        headers: new Headers(),
      }),
      matches: matchRouter.createCaller({
        db,
        session: session(id, username),
        clientIp: "127.0.0.1",
        headers: new Headers(),
      }),
    });
    const owner = callerFor("owner", "owner");
    const member = callerFor("member", "member");
    const admin = callerFor("other", "other");
    const outsiderUser = userRouter.createCaller({
      db,
      session: session("other", "other"),
      clientIp: "127.0.0.1",
      headers: new Headers(),
    });

    await assert.rejects(
      member.team.disbandTeam({ teamId: "team-owner" }),
      (error: { code?: string }) => error.code === "FORBIDDEN",
    );
    await admin.team.sendTeamInvite({
      teamId: "team-owner",
      inviteeUserName: "owner2",
    });
    await assert.rejects(
      owner.team.sendTeamInvite({
        teamId: "team-owner",
        inviteeUserName: "owner2",
      }),
      (error: { code?: string }) => error.code === "CONFLICT",
    );
    await assert.rejects(
      member.team.sendTeamInvite({
        teamId: "team-owner",
        inviteeUserName: "invitee",
      }),
      (error: { code?: string }) => error.code === "FORBIDDEN",
    );

    await owner.team.sendTeamInvite({
      teamId: "team-owner",
      inviteeUserName: "invitee",
    });
    const [invite] = await db
      .select()
      .from(schema.notificationsTable)
      .where(eq(schema.notificationsTable.userId, "invitee"));
    await assert.rejects(
      outsiderUser.acceptFriendRequest({ id: invite.id }),
    );

    const inviteeUser = await userRouter.createCaller({
      db,
      session: session("invitee", "invitee"),
      clientIp: "127.0.0.1",
      headers: new Headers(),
    });
    await inviteeUser.acceptFriendRequest({ id: invite.id });
    const membership = await db.query.teamMembersTable.findFirst({
      where: and(
        eq(schema.teamMembersTable.userId, "invitee"),
        eq(schema.teamMembersTable.teamId, "team-owner"),
      ),
    });
    assert.equal(membership?.userId, "invitee");
    await assert.rejects(
      inviteeUser.acceptFriendRequest({ id: invite.id }),
      (error: { code?: string }) => error.code === "NOT_FOUND",
    );

    await db.insert(schema.notificationsTable).values({
      id: "expired-invite",
      userId: "invitee",
      userName: "owner",
      from: "owner",
      type: "team-invite",
      resourceId: "team-owner",
      expiresAt: new Date(Date.now() - 1000),
    });
    await assert.rejects(
      inviteeUser.acceptFriendRequest({ id: "expired-invite" }),
      (error: { code?: string }) => error.code === "PRECONDITION_FAILED",
    );
    await owner.team.disbandTeam({ teamId: "team-member" });
    assert.equal(
      await db.query.teams.findFirst({
        where: eq(schema.teams.id, "team-member"),
      }),
      undefined,
    );

    const addFreeMatch = async (id: string, creatorTeamId: string) => {
      await db.insert(schema.nonCashMatch).values({
        matchId: id,
        gameTitle: "fortnite",
        teamName: creatorTeamId,
        createdBy: creatorTeamId === "team-owner" ? "owner" : "owner2",
        creatorTeamId,
        platform: ["pc"],
        matchName: id,
        matchType: "duos",
        teamSize: "2",
        startTime: future,
        rules: [],
      });
      await db.insert(schema.matches).values({
        id,
        teamId: creatorTeamId,
        nonCashMatchId: id,
      });
      await db.insert(schema.teamsToMatches).values({
        team_id: creatorTeamId,
        match_id: id,
      });
    };

    const matchCaller = matchRouter.createCaller({
      db,
      session: session("owner-2", "owner2"),
      clientIp: "127.0.0.1",
      headers: new Headers(),
    });
    const notOwnerMatchCaller = matchRouter.createCaller({
      db,
      session: session("owner", "owner"),
      clientIp: "127.0.0.1",
      headers: new Headers(),
    });
    await addFreeMatch("free-race", "team-owner");
    await assert.rejects(
      notOwnerMatchCaller.enrollTeamToMoneyMatch({
        matchId: "free-race",
        acceptingTeamId: "team-acceptor",
      }),
      (error: { code?: string }) => error.code === "FORBIDDEN",
    );
    const acceptors = ["team-acceptor", "team-racer-2"];
    const raced = await Promise.allSettled(
      acceptors.map((acceptingTeamId) =>
        matchCaller.enrollTeamToMoneyMatch({
          matchId: "free-race",
          acceptingTeamId,
        }),
      ),
    );
    assert.equal(raced.filter((result) => result.status === "fulfilled").length, 1);
    const acceptedMatch = await db.query.matches.findFirst({
      where: eq(schema.matches.id, "free-race"),
    });
    assert.ok(acceptedMatch?.acceptingTeamId);
    const associations = await db
      .select()
      .from(schema.teamsToMatches)
      .where(eq(schema.teamsToMatches.match_id, "free-race"));
    assert.equal(associations.length, 2);

    await addFreeMatch("expired-match", "team-owner");
    await db
      .update(schema.nonCashMatch)
      .set({ startTime: new Date(Date.now() - 60 * 1000).toISOString() })
      .where(eq(schema.nonCashMatch.matchId, "expired-match"));
    await assert.rejects(
      matchCaller.enrollTeamToMoneyMatch({
        matchId: "expired-match",
        acceptingTeamId: "team-acceptor",
      }),
      (error: { code?: string }) => error.code === "PRECONDITION_FAILED",
    );

    await db.insert(schema.moneyMatch).values({
      matchId: "paid-match",
      gameTitle: "fortnite",
      teamName: "Owner Team",
      createdBy: "owner",
      creatorTeamId: "team-owner",
      platform: ["pc"],
      matchName: "Paid",
      matchType: "duos",
      matchEntry: 10,
      teamSize: "2",
      startTime: future,
      rules: [{ foo: "bar" }],
    });
    await db.insert(schema.matches).values({
      id: "paid-match",
      teamId: "team-owner",
      moneyMatchId: "paid-match",
    });
    await db.insert(schema.teamsToMatches).values({
      team_id: "team-owner",
      match_id: "paid-match",
    });
    await assert.rejects(
      matchCaller.enrollTeamToMoneyMatch({
        matchId: "paid-match",
        acceptingTeamId: "team-acceptor",
      }),
      (error: { code?: string }) => error.code === "FORBIDDEN",
    );

    await db.insert(schema.tournaments).values({
      id: "last-spot",
      name: "Last Spot",
      game: "fortnite",
      category: "duos",
      tournament_type: "free",
      platform: ["pc"],
      entry: "free",
      team_size: "2",
      max_teams: 1,
      enrolled: 0,
      start_time: future,
      rules: [{ foo: "bar" }],
      created_by: "owner",
    });
    const tournamentCaller1 = matchRouter.createCaller({
      db,
      session: session("owner", "owner"),
      clientIp: "127.0.0.1",
      headers: new Headers(),
    });
    const tournamentCaller2 = matchRouter.createCaller({
      db,
      session: session("owner-2", "owner2"),
      clientIp: "127.0.0.1",
      headers: new Headers(),
    });
    await assert.rejects(
      tournamentCaller1.enrollTeamToTournament({
        tournamentId: "last-spot",
        teamId: "team-racer-2",
      }),
      (error: { code?: string }) => error.code === "FORBIDDEN",
    );
    const enrollments = await Promise.allSettled([
      tournamentCaller1.enrollTeamToTournament({
        tournamentId: "last-spot",
        teamId: "team-racer-1",
      }),
      tournamentCaller2.enrollTeamToTournament({
        tournamentId: "last-spot",
        teamId: "team-racer-2",
      }),
    ]);
    assert.equal(
      enrollments.filter((result) => result.status === "fulfilled").length,
      1,
    );
    const [tournament] = await db
      .select()
      .from(schema.tournaments)
      .where(eq(schema.tournaments.id, "last-spot"));
    const enrolledTeams = await db
      .select()
      .from(schema.tournamentTeamsEnrolled)
      .where(eq(schema.tournamentTeamsEnrolled.tournamentId, "last-spot"));
    assert.equal(tournament?.enrolled, 1);
    assert.equal(enrolledTeams.length, 1);
    const winnerCaller =
      enrolledTeams[0]?.teamId === "team-racer-1"
        ? tournamentCaller1
        : tournamentCaller2;
    await assert.rejects(
      winnerCaller.enrollTeamToTournament({
        tournamentId: "last-spot",
        teamId: enrolledTeams[0]!.teamId,
      }),
    );

    const publicUser = userRouter.createCaller({
      db,
      session: null,
      clientIp: "127.0.0.1",
      headers: new Headers(),
    });
    await assert.rejects(
      publicUser.create({
        email: " OWNER@EXAMPLE.TEST ",
        password: "a-strong-password",
        username: "new_user",
        firstName: "New",
        lastName: "User",
      }),
      (error: { code?: string }) => error.code === "CONFLICT",
    );
    const genericReset = await publicUser.requestPasswordReset({
      email: "missing@example.test",
    });
    assert.equal(
      genericReset,
      await publicUser.requestPasswordReset({ email: "other-missing@example.test" }),
    );

    const tokenValue = "single-use-reset-token";
    await db.insert(schema.authRecoveryTokens).values({
      tokenHash: createHash("sha256").update(tokenValue).digest("hex"),
      userId: "owner",
      purpose: "password_reset",
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });
    await publicUser.resetPassword({
      token: tokenValue,
      password: "new-password-is-long",
    });
    const [changedUser] = await db
      .select({ password: schema.users.password })
      .from(schema.users)
      .where(eq(schema.users.id, "owner"));
    assert.notEqual(changedUser?.password, "old");
    await publicUser.resetPassword({
      token: tokenValue,
      password: "another-new-password",
    });
    const [unchangedUser] = await db
      .select({ password: schema.users.password })
      .from(schema.users)
      .where(eq(schema.users.id, "owner"));
    assert.equal(unchangedUser?.password, changedUser?.password);
  } finally {
    await client.close();
  }
});
