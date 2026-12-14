import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import {
  DEFAULT_RATING,
  DEFAULT_RD,
  DEFAULT_VOLATILITY,
  predictTeamWinProbability,
  updateGlicko2Rating,
} from '../src/services/glicko2.js';
import { solveBalancedPug } from '../src/services/pugSolver.js';
import {
  computeWeightedMeritScore,
  REQUIRED_BLIND_REVIEWS,
  sanitizeTryoutForView,
} from '../src/services/tryoutService.js';
import { applyVetoAction, createVetoRoom } from '../src/services/vetoEngine.js';
import { createTournamentBracket, reportBracketMatchScore } from '../src/services/bracketEngine.js';
import { MeritDatabase } from '../src/db/database.js';
import { createApp } from '../src/app.js';
import { escapeCsvCell } from '../src/routes/export.js';
import { isAllowedDiscordWebhookUrl } from '../src/routes/discord.js';
import type { PugCandidate, TournamentTeam, TryoutReviewRow, TryoutSubmissionRow } from '../src/types.js';

test('Glicko-2 math: reference update, upset weighting, RD shrinkage, and win prob symmetry', () => {
  // Mark Glickman paper example: player 1500 (RD 200, vol 0.06) plays 1400(30) win, 1550(100) loss, 1700(300) loss
  const paperRes = updateGlicko2Rating(
    { rating: 1500, rd: 200, volatility: 0.06 },
    [
      { opponentRating: 1400, opponentRd: 30, score: 1 },
      { opponentRating: 1550, opponentRd: 100, score: 0 },
      { opponentRating: 1700, opponentRd: 300, score: 0 },
    ]
  );
  // Paper reference values: rating ≈ 1464.06, RD ≈ 151.52, volatility ≈ 0.05999
  assert.ok(Math.abs(paperRes.rating - 1464.06) < 1.5, `Expected ~1464.06, got ${paperRes.rating}`);
  assert.ok(Math.abs(paperRes.rd - 151.52) < 1.5, `Expected ~151.52, got ${paperRes.rd}`);
  assert.ok(paperRes.rd < 200, 'RD must decrease after played matches');

  // Upset win vs 1900 should yield strictly greater delta than expected win vs 1300
  const base = { rating: DEFAULT_RATING, rd: 100, volatility: DEFAULT_VOLATILITY };
  const upsetWin = updateGlicko2Rating(base, [{ opponentRating: 1900, opponentRd: 60, score: 1 }]);
  const expectedWin = updateGlicko2Rating(base, [{ opponentRating: 1300, opponentRd: 60, score: 1 }]);
  assert.ok(upsetWin.ratingDelta > expectedWin.ratingDelta * 2, 'Upset gain should exceed expected win gain');

  // Team win probability symmetry
  const teamA = [{ rating: 1820, rd: 60 }, { rating: 1780, rd: 65 }];
  const teamB = [{ rating: 1620, rd: 60 }, { rating: 1580, rd: 65 }];
  const predAB = predictTeamWinProbability(teamA, teamB);
  const predBA = predictTeamWinProbability(teamB, teamA);
  assert.ok(predAB.winProbA > 0.65);
  assert.ok(Math.abs(predAB.winProbA + predAB.winProbB - 1) < 0.001);
  assert.ok(Math.abs(predAB.winProbA - predBA.winProbB) < 0.001);

  // Inactivity increases RD
  const idle = updateGlicko2Rating({ rating: 1650, rd: 60, volatility: 0.06 }, []);
  assert.ok(idle.rd > 60 && idle.rd <= DEFAULT_RD);
});

test('Blind Tryout strict anonymizer: strips identity until >=3 reviews lock', () => {
  const secretRow: TryoutSubmissionRow = {
    id: 'try-test-1',
    candidateCode: 'TR-999',
    playerId: null,
    playerHandle: 'SecretFamousNRI',
    city: 'Los Angeles (NRI)',
    regionTag: 'NRI-NA',
    isNri: 1,
    pastOrgs: 'Big Clout Org Academy',
    discordTag: 'clout#0001',
    game: 'OW2',
    role: 'Tank',
    heroPoolJson: JSON.stringify(['Wrecking Ball', 'Winston']),
    vodUrl: 'https://youtu.be/test-vod',
    vodTitle: 'Ilios Scrim POV',
    durationSec: 600,
    submittedAt: new Date().toISOString(),
    revealedAt: null,
  };

  const makeReview = (i: number): TryoutReviewRow => ({
    id: `r-${i}`,
    tryoutId: secretRow.id,
    reviewerAlias: `Coach_${i}`,
    mechanics: 8,
    positioning: 9,
    commsTiming: 8,
    ultEconomy: 7,
    adaptability: 9,
    weightedScore: computeWeightedMeritScore({
      mechanics: 8,
      positioning: 9,
      commsTiming: 8,
      ultEconomy: 7,
      adaptability: 9,
    }),
    summary: 'Clean engages.',
    createdAt: new Date().toISOString(),
  });

  // 0, 1, 2 reviews => MUST stay blind locked & zero identity leakage in serialized JSON
  for (const count of [0, 1, 2]) {
    const reviews = Array.from({ length: count }, (_, i) => makeReview(i + 1));
    const view = sanitizeTryoutForView(secretRow, reviews);
    assert.equal(view.isRevealed, false);
    assert.equal(view.blindStatus, 'BLIND_LOCKED');
    assert.equal(view.revealedIdentity, null);
    const serialized = JSON.stringify(view);
    assert.ok(!serialized.includes('SecretFamousNRI'), 'Handle leaked during blind lock!');
    assert.ok(!serialized.includes('Los Angeles'), 'City leaked during blind lock!');
    assert.ok(!serialized.includes('Big Clout Org'), 'Past org leaked during blind lock!');
  }

  // 3 reviews => unlocked & merit score computed transparently
  const threeReviews = [makeReview(1), makeReview(2), makeReview(3)];
  const revealed = sanitizeTryoutForView(secretRow, threeReviews);
  assert.equal(revealed.reviewCount, REQUIRED_BLIND_REVIEWS);
  assert.equal(revealed.isRevealed, true);
  assert.equal(revealed.blindStatus, 'MERIT_REVEALED');
  assert.equal(revealed.meritScore, 82.5);
  assert.equal(revealed.revealedIdentity?.playerHandle, 'SecretFamousNRI');
  assert.equal(revealed.revealedIdentity?.isNri, true);
});

test('Balanced PUG solver: 5v5 OW2 & 6v6 Marvel Rivals optimal balance and role spread', () => {
  const players: PugCandidate[] = [
    { playerId: 'p1', handle: 'T1', city: 'Chennai', primaryRole: 'Tank', secondaryRole: 'Flex', heroPool: ['Ball'], rating: 1920, rd: 55, volatility: 0.06 },
    { playerId: 'p2', handle: 'T2', city: 'Hyderabad', primaryRole: 'Tank', secondaryRole: 'Tank', heroPool: ['Rein'], rating: 1840, rd: 60, volatility: 0.06 },
    { playerId: 'p3', handle: 'D1', city: 'Bengaluru', primaryRole: 'DPS', secondaryRole: 'Flex', heroPool: ['Tracer'], rating: 1890, rd: 58, volatility: 0.06 },
    { playerId: 'p4', handle: 'D2', city: 'Mumbai', primaryRole: 'DPS', secondaryRole: 'DPS', heroPool: ['Sojourn'], rating: 1810, rd: 62, volatility: 0.06 },
    { playerId: 'p5', handle: 'D3', city: 'Delhi', primaryRole: 'DPS', secondaryRole: 'Flex', heroPool: ['Genji'], rating: 1750, rd: 65, volatility: 0.06 },
    { playerId: 'p6', handle: 'D4', city: 'Pune', primaryRole: 'DPS', secondaryRole: 'DPS', heroPool: ['Widow'], rating: 1720, rd: 68, volatility: 0.06 },
    { playerId: 'p7', handle: 'S1', city: 'Chennai', primaryRole: 'Support', secondaryRole: 'Flex', heroPool: ['Ana'], rating: 1870, rd: 58, volatility: 0.06 },
    { playerId: 'p8', handle: 'S2', city: 'Kochi', primaryRole: 'Support', secondaryRole: 'Support', heroPool: ['Kiriko'], rating: 1830, rd: 60, volatility: 0.06 },
    { playerId: 'p9', handle: 'S3', city: 'Bengaluru', primaryRole: 'Support', secondaryRole: 'Support', heroPool: ['Lucio'], rating: 1760, rd: 64, volatility: 0.06 },
    { playerId: 'p10', handle: 'S4', city: 'Mumbai', primaryRole: 'Support', secondaryRole: 'Flex', heroPool: ['Brig'], rating: 1710, rd: 69, volatility: 0.06 },
    { playerId: 'p11', handle: 'T3', city: 'Chennai', primaryRole: 'Tank', secondaryRole: 'Flex', heroPool: ['Magneto'], rating: 1780, rd: 65, volatility: 0.06 },
    { playerId: 'p12', handle: 'T4', city: 'Kolkata', primaryRole: 'Tank', secondaryRole: 'Support', heroPool: ['Strange'], rating: 1740, rd: 70, volatility: 0.06 },
  ];

  // 10-player OW2 (5v5)
  const res10 = solveBalancedPug(players.slice(0, 10), 'OW2');
  assert.equal(res10.evaluatedSplits, 126);
  assert.equal(res10.bestSplit.teamA.length, 5);
  assert.equal(res10.bestSplit.teamB.length, 5);
  assert.equal(res10.bestSplit.roleCoverageA.Tank, 1);
  assert.equal(res10.bestSplit.roleCoverageB.Tank, 1);
  assert.ok(res10.bestSplit.ratingDelta <= 15, `Expected tight delta, got ${res10.bestSplit.ratingDelta}`);
  assert.ok(Math.abs(res10.bestSplit.winProbA - 0.5) < 0.05);

  // 12-player Marvel Rivals (6v6)
  const res12 = solveBalancedPug(players, 'Marvel Rivals');
  assert.equal(res12.evaluatedSplits, 462);
  assert.equal(res12.bestSplit.teamA.length, 6);
  assert.equal(res12.bestSplit.teamB.length, 6);
  assert.equal(res12.bestSplit.roleCoverageA.Tank, 2);
  assert.equal(res12.bestSplit.roleCoverageB.Tank, 2);
  assert.ok(res12.bestSplit.ratingDelta <= 15);
});

test('Map-Veto state machine: BO3 full flow, turn enforcement, and auto-decider', () => {
  let room = createVetoRoom({
    id: 'veto-t1',
    title: 'Finals BO3',
    game: 'OW2',
    format: 'BO3',
    teamA: 'Chennai Dive',
    teamB: 'Mumbai Flash',
  });

  // Out-of-turn Team B rejected
  assert.throws(() => applyVetoAction(room, 'B', 'Ilios'), /Out-of-turn/);

  room = applyVetoAction(room, 'A', 'Route 66'); // BAN A
  room = applyVetoAction(room, 'B', 'Dorado'); // BAN B
  assert.equal(room.currentAction, 'PICK');
  assert.equal(room.currentTurnTeam, 'A');

  // Re-picking banned map rejected
  assert.throws(() => applyVetoAction(room, 'A', 'Route 66'), /not available/);

  room = applyVetoAction(room, 'A', "King's Row"); // PICK A
  room = applyVetoAction(room, 'B', 'Lijiang Tower'); // PICK B
  room = applyVetoAction(room, 'A', 'Oasis'); // BAN A
  room = applyVetoAction(room, 'B', 'Watchpoint: Gibraltar'); // BAN B

  assert.equal(room.status, 'COMPLETED');
  assert.equal(room.pickedMaps.length, 3);
  assert.equal(room.pickedMaps[0].mapName, "King's Row");
  assert.equal(room.pickedMaps[1].mapName, 'Lijiang Tower');
  assert.equal(room.pickedMaps[2].mapName, 'Ilios');
  assert.equal(room.pickedMaps[2].pickedBy, 'DECIDER');
});

test('Weekend Cup Bracket engine: Double-Elimination advancement and lower bracket drop', () => {
  const teams: TournamentTeam[] = Array.from({ length: 8 }, (_, i) => ({
    id: `tm-${i + 1}`,
    name: `Squad ${i + 1}`,
    tag: `SQ${i + 1}`,
    seed: i + 1,
    city: 'Chennai',
    playerIds: [],
    avgRating: 1800 - i * 25,
  }));

  let cup = createTournamentBracket({
    id: 'cup-test',
    name: 'Test Double Elim',
    game: 'Valorant',
    format: 'DOUBLE_ELIM',
    teams,
  });

  assert.equal(cup.matches.length, 14);
  const r1 = reportBracketMatchScore(cup, 'UQ-1', 2, 0);
  cup = r1.tournament;
  const r2 = reportBracketMatchScore(cup, 'UQ-2', 1, 2);
  cup = r2.tournament;

  const upperSemi1 = cup.matches.find((m) => m.id === 'US-1')!;
  const lowerR1A = cup.matches.find((m) => m.id === 'LR1-1')!;
  assert.equal(upperSemi1.status, 'READY');
  assert.equal(upperSemi1.teamAId, 'tm-1');
  assert.equal(upperSemi1.teamBId, 'tm-5');
  assert.equal(lowerR1A.status, 'READY');
  assert.equal(lowerR1A.teamAId, 'tm-8');
  assert.equal(lowerR1A.teamBId, 'tm-4');
});

test('Full REST API & SQLite WAL integration: blind reveal, PUG Glicko-2 commit, veto & bracket', async () => {
  const db = new MeritDatabase(':memory:');
  const app = createApp(db);

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  try {
    // 1. Health + Overview
    const healthRes = await fetch(`${baseUrl}/health`);
    assert.equal(healthRes.status, 200);
    const health = (await healthRes.json()) as { ok: boolean };
    assert.equal(health.ok, true);

    // 2. Blind tryout TR-409 starts at 2/3 reviews (BLIND_LOCKED, no handle leaked)
    const tryoutsRes = await fetch(`${baseUrl}/tryouts/try-409`);
    assert.equal(tryoutsRes.status, 200);
    const beforeData = (await tryoutsRes.json()) as { tryout: { isRevealed: boolean; revealedIdentity: unknown } };
    assert.equal(beforeData.tryout.isRevealed, false);
    assert.equal(beforeData.tryout.revealedIdentity, null);

    // 3. Submit 3rd review -> unlocks identity & computes Merit Score!
    const revRes = await fetch(`${baseUrl}/tryouts/try-409/reviews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reviewerAlias: 'Coach_Tarun',
        mechanics: 9.4,
        positioning: 9.1,
        commsTiming: 9.0,
        ultEconomy: 8.8,
        adaptability: 9.2,
        summary: 'Zero wasted cooldowns; elite Ball tempo.',
      }),
    });
    assert.equal(revRes.status, 201);
    const revJson = (await revRes.json()) as {
      justUnlocked: boolean;
      tryout: { isRevealed: boolean; revealedIdentity: { playerHandle: string; city: string } | null; meritScore: number };
    };
    assert.equal(revJson.justUnlocked, true);
    assert.equal(revJson.tryout.isRevealed, true);
    assert.equal(revJson.tryout.revealedIdentity?.playerHandle, 'KaveriBall');
    assert.equal(revJson.tryout.revealedIdentity?.city, 'Chennai');
    assert.ok(revJson.tryout.meritScore >= 85);

    // Duplicate reviewer blocked
    const dupRes = await fetch(`${baseUrl}/tryouts/try-409/reviews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reviewerAlias: 'Coach_Tarun',
        mechanics: 8,
        positioning: 8,
        commsTiming: 8,
        ultEconomy: 8,
        adaptability: 8,
        summary: 'Duplicate attempt.',
      }),
    });
    assert.equal(dupRes.status, 400);

    // 4. PUG Solve + Commit updates Glicko-2 ladder
    const ladderBefore = (await (await fetch(`${baseUrl}/ladder?game=OW2`)).json()) as {
      entries: Array<{ playerId: string; rating: number }>;
    };
    const tenIds = ladderBefore.entries.slice(0, 10).map((e) => e.playerId);
    const solveRes = await fetch(`${baseUrl}/pugs/solve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ game: 'OW2', playerIds: tenIds }),
    });
    assert.equal(solveRes.status, 200);
    const solved = (await solveRes.json()) as {
      bestSplit: { teamA: Array<{ playerId: string }>; teamB: Array<{ playerId: string }> };
    };

    const pA0 = solved.bestSplit.teamA[0].playerId;
    const ratingBefore = ladderBefore.entries.find((e) => e.playerId === pA0)!.rating;

    const commitRes = await fetch(`${baseUrl}/pugs/commit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        game: 'OW2',
        mapName: 'Ilios',
        teamAIds: solved.bestSplit.teamA.map((p) => p.playerId),
        teamBIds: solved.bestSplit.teamB.map((p) => p.playerId),
        winner: 'A',
      }),
    });
    assert.equal(commitRes.status, 201);
    const committed = (await commitRes.json()) as { ladder: Array<{ playerId: string; rating: number }> };
    const ratingAfter = committed.ladder.find((e) => e.playerId === pA0)!.rating;
    assert.ok(ratingAfter > ratingBefore, 'Winning PUG must increase player Glicko-2 rating');

    // 5. Tournament report updates bracket & Glicko-2
    const reportRes = await fetch(`${baseUrl}/tournaments/cup-ow2-s1/matches/UQ-3/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scoreA: 2, scoreB: 1 }),
    });
    assert.equal(reportRes.status, 200);
    const repData = (await reportRes.json()) as { glickoChanges: Array<{ ratingDelta: number }> };
    assert.ok(repData.glickoChanges.length >= 2);

    // 6. Veto action
    const vetoRes = await fetch(`${baseUrl}/vetos/veto-ow2-live/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ team: 'A', mapName: "King's Row" }),
    });
    assert.equal(vetoRes.status, 200);
    const vetoData = (await vetoRes.json()) as { veto: { pickedMaps: Array<{ mapName: string }> } };
    assert.equal(vetoData.veto.pickedMaps[0].mapName, "King's Row");
  } finally {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  }
});

test('Export API: GET /api/export/tryouts.json NEVER leaks locked candidate identities', async () => {
  const db = new MeritDatabase(':memory:');
  const app = createApp(db);

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  try {
    // Submit a brand-new canary candidate with distinct secret fields (0/3 reviews -> strictly BLIND_LOCKED)
    const canaryHandle = 'CanarySecretPro999';
    const canaryCity = 'SecretOverseasCity';
    const canaryOrg = 'MegaCloutNepoAcademy';
    const canaryDiscord = 'canarysecret#7777';

    const createRes = await fetch(`${baseUrl}/tryouts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        playerHandle: canaryHandle,
        city: canaryCity,
        isNri: true,
        pastOrgs: canaryOrg,
        discordTag: canaryDiscord,
        game: 'OW2',
        role: 'Tank',
        heroPool: ['Wrecking Ball', 'Sigma'],
        vodUrl: 'https://youtu.be/canary-blind-vod',
        vodTitle: 'Canary Blind VOD — Busan Control',
        durationSec: 640,
      }),
    });
    assert.equal(createRes.status, 201);

    const exportRes = await fetch(`${baseUrl}/export/tryouts.json`);
    assert.equal(exportRes.status, 200);
    assert.ok(
      exportRes.headers.get('content-type')?.includes('application/json'),
      'Expected JSON content-type on tryouts export'
    );
    assert.ok(
      exportRes.headers.get('content-disposition')?.includes('merit-gg-tryouts'),
      'Expected attachment filename header'
    );

    const rawText = await exportRes.text();

    // Zero leakage of canary or seeded locked candidates (TR-409 KaveriBall, TR-412 BayAreaResume, TR-421 HitechSpidey, TR-424 BandraSmoke)
    for (const forbidden of [
      canaryHandle,
      canaryCity,
      canaryOrg,
      canaryDiscord,
      'KaveriBall',
      'BayAreaResume',
      'San Jose (NRI)',
      'Ex-NA Collegiate T3 Sub',
      'HitechSpidey',
      'BandraSmoke',
    ]) {
      assert.ok(!rawText.includes(forbidden), `LEAK DETECTED in /api/export/tryouts.json: found "${forbidden}"`);
    }

    const parsed = JSON.parse(rawText) as {
      strictBlindAnonymization: boolean;
      blindLockedCount: number;
      revealedCount: number;
      tryouts: Array<{
        candidateCode: string;
        isRevealed: boolean;
        blindStatus: string;
        reviewCount: number;
        requiredReviews: number;
        revealedIdentity: { playerHandle: string; city: string } | null;
      }>;
    };

    assert.equal(parsed.strictBlindAnonymization, true);
    assert.ok(parsed.blindLockedCount >= 5, 'Expected seeded locked + canary candidates');
    assert.ok(parsed.revealedCount >= 2, 'Expected revealed seeded candidates (TR-415, TR-418)');

    for (const candidate of parsed.tryouts) {
      if (!candidate.isRevealed || candidate.reviewCount < candidate.requiredReviews) {
        assert.equal(candidate.blindStatus, 'BLIND_LOCKED');
        assert.equal(
          candidate.revealedIdentity,
          null,
          `Locked candidate ${candidate.candidateCode} MUST have revealedIdentity === null`
        );
      } else {
        assert.equal(candidate.blindStatus, 'MERIT_REVEALED');
        assert.ok(candidate.revealedIdentity !== null);
        assert.ok(candidate.revealedIdentity.playerHandle.length > 0);
      }
    }
  } finally {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  }
});

test('Export API: GET /api/export/ladder.csv and tournaments.json return valid RFC-4180 CSV & JSON', async () => {
  const db = new MeritDatabase(':memory:');
  const app = createApp(db);

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  try {
    // 1. Valid OW2 ladder CSV
    const csvRes = await fetch(`${baseUrl}/export/ladder.csv?game=OW2`);
    assert.equal(csvRes.status, 200);
    assert.ok(csvRes.headers.get('content-type')?.includes('text/csv'), 'Expected text/csv content-type');
    assert.ok(
      csvRes.headers.get('content-disposition')?.includes('merit-gg-ladder-ow2.csv'),
      'Expected CSV attachment filename'
    );

    const csvText = await csvRes.text();
    const lines = csvText.trim().split(/\r?\n/);
    assert.equal(
      lines[0],
      'meritRank,handle,city,game,primaryRole,secondaryRole,rating,rd,volatility,wins,losses,winRate,streak,tier,heroPool'
    );
    assert.equal(lines.length, 21, 'Expected header + 20 seeded OW2 ladder players');

    const topCols = lines[1].split(',');
    assert.equal(topCols[0], '1', 'First row must be meritRank #1');
    assert.equal(topCols[1], 'KaveriBall', 'Top OW2 seeded player should be KaveriBall');
    assert.equal(topCols[3], 'OW2');
    assert.ok(Number(topCols[6]) > 1800, 'Expected valid Glicko-2 rating column');

    // 2. Marvel Rivals ladder CSV
    const rivalsRes = await fetch(`${baseUrl}/export/ladder.csv?game=${encodeURIComponent('Marvel Rivals')}`);
    assert.equal(rivalsRes.status, 200);
    const rivalsLines = (await rivalsRes.text()).trim().split(/\r?\n/);
    assert.equal(rivalsLines.length, 21);
    assert.ok(rivalsLines[1].includes('Marvel Rivals'));

    // 3. Invalid game rejected with 400
    const badRes = await fetch(`${baseUrl}/export/ladder.csv?game=INVALID_TITLE`);
    assert.equal(badRes.status, 400);

    // 4. Tournaments JSON export
    const tourRes = await fetch(`${baseUrl}/export/tournaments.json`);
    assert.equal(tourRes.status, 200);
    const tourData = (await tourRes.json()) as {
      service: string;
      totalTournaments: number;
      tournaments: Array<{ id: string; name: string }>;
    };
    assert.equal(tourData.service, 'merit-gg-india');
    assert.ok(tourData.totalTournaments >= 1);
    assert.ok(tourData.tournaments.length === tourData.totalTournaments);
  } finally {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  }
});

test('Discord Rich Embed API: ladder_top5 & balanced_pug generate authentic Discord Embed JSON', async () => {
  const db = new MeritDatabase(':memory:');
  const app = createApp(db);

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  try {
    // 1. ladder_top5 for OW2
    const top5Res = await fetch(`${baseUrl}/discord/embed-preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'ladder_top5', game: 'OW2' }),
    });
    assert.equal(top5Res.status, 200);
    const top5 = (await top5Res.json()) as {
      ok: boolean;
      type: string;
      payload: {
        username: string;
        embeds: Array<{ title: string; description: string; color: number; fields: Array<{ name: string; value: string }> }>;
      };
      markdown: string;
      meta: { count: number; leader: string };
    };
    assert.equal(top5.ok, true);
    assert.equal(top5.type, 'ladder_top5');
    assert.equal(top5.payload.username, 'MERIT.GG INDIA');
    assert.equal(top5.payload.embeds.length, 1);
    assert.ok(top5.payload.embeds[0].title.includes('OW2'));
    assert.ok(top5.payload.embeds[0].description.includes('KaveriBall'));
    assert.equal(top5.meta.count, 5);
    assert.ok(top5.markdown.includes('KaveriBall'));

    // 2. balanced_pug for Valorant
    const pugRes = await fetch(`${baseUrl}/discord/embed-preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'balanced_pug', game: 'Valorant', mapName: 'Ascent' }),
    });
    assert.equal(pugRes.status, 200);
    const pugData = (await pugRes.json()) as {
      ok: boolean;
      payload: { embeds: Array<{ title: string; fields: Array<{ name: string; value: string }> }> };
      meta: { winProbA: number; winProbB: number };
    };
    assert.equal(pugData.ok, true);
    assert.ok(pugData.payload.embeds[0].title.includes('Valorant'));
    assert.ok(pugData.payload.embeds[0].fields.some((f) => f.name.includes('Team A')));
    assert.ok(pugData.payload.embeds[0].fields.some((f) => f.name.includes('Team B')));
    assert.ok(Math.abs(pugData.meta.winProbA + pugData.meta.winProbB - 1) < 0.01);
  } finally {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  }
});

test('Discord Rich Embed API: tryout_reveal REFUSES locked blind candidate TR-409 with HTTP 403 (zero identity leak)', async () => {
  const db = new MeritDatabase(':memory:');
  const app = createApp(db);

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  try {
    // 1. Refuse TR-409 by candidateCode on embed-preview -> HTTP 403 + zero identity leak
    const lockedByCodeRes = await fetch(`${baseUrl}/discord/embed-preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'tryout_reveal', candidateCode: 'TR-409' }),
    });
    assert.equal(lockedByCodeRes.status, 403, 'Locked blind candidate TR-409 MUST be refused with HTTP 403');
    const lockedText = await lockedByCodeRes.text();
    for (const forbidden of ['KaveriBall', 'Chennai', 'kaveriball#044', 'Scrim Collective']) {
      assert.ok(!lockedText.includes(forbidden), `BLIND LEAK DETECTED in 403 response: found "${forbidden}"`);
    }
    const lockedJson = JSON.parse(lockedText) as { code: string };
    assert.equal(lockedJson.code, 'BLIND_LOCKED');

    // 2. Refuse try-409 by tryoutId on /discord/announce as well -> HTTP 403
    const lockedAnnounceRes = await fetch(`${baseUrl}/discord/announce`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'tryout_reveal', tryoutId: 'try-409', dryRun: true }),
    });
    assert.equal(lockedAnnounceRes.status, 403, 'Announce endpoint MUST refuse locked blind candidate with HTTP 403');
    const lockedAnnounceText = await lockedAnnounceRes.text();
    assert.ok(!lockedAnnounceText.includes('KaveriBall'), 'Announce 403 must never leak handle');

    // 3. Revealed candidate TR-415 succeeds with HTTP 200 and authentic embed
    const revealedRes = await fetch(`${baseUrl}/discord/embed-preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'tryout_reveal', candidateCode: 'TR-415' }),
    });
    assert.equal(revealedRes.status, 200);
    const revealedData = (await revealedRes.json()) as {
      ok: boolean;
      payload: { embeds: Array<{ title: string; fields: Array<{ value: string }> }> };
      meta: { playerHandle: string; candidateCode: string };
    };
    assert.equal(revealedData.ok, true);
    assert.equal(revealedData.meta.candidateCode, 'TR-415');
    assert.equal(revealedData.meta.playerHandle, 'NammaJett');
    assert.ok(revealedData.payload.embeds[0].title.includes('NammaJett'));
  } finally {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  }
});

test('Coach Scrim Scorecards API: GET/POST/DELETE /api/scrims persist cleanly to SQLite', async () => {
  const db = new MeritDatabase(':memory:');
  const app = createApp(db);

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  try {
    // 1. GET seeded scrim logs
    const initialRes = await fetch(`${baseUrl}/scrims`);
    assert.equal(initialRes.status, 200);
    const initialData = (await initialRes.json()) as { scrims: Array<{ id: string; game: string }> };
    assert.ok(initialData.scrims.length >= 3, 'Expected seeded scrim scorecards');

    // 2. POST new scrim scorecard
    const createRes = await fetch(`${baseUrl}/scrims`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        game: 'OW2',
        opponent: 'Mumbai Flashpoint',
        mapName: "King's Row",
        scoreUs: 3,
        scoreThem: 2,
        mvp: 'FilterKaapiAna',
        keyMistake: 'Late rotation to Bookshop high ground on Streets defense.',
        nextScrimDrill: 'Drill 10-second pre-fight high-ground staging with Lucio speed amp.',
        coachAuthor: 'Coach_Tarun',
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as {
      scrim: { id: string; result: string; mvp: string; mapName: string };
    };
    assert.equal(created.scrim.result, 'WIN');
    assert.equal(created.scrim.mvp, 'FilterKaapiAna');
    assert.equal(created.scrim.mapName, "King's Row");

    // 3. Verify persisted & filterable by game
    const ow2Res = await fetch(`${baseUrl}/scrims?game=OW2`);
    assert.equal(ow2Res.status, 200);
    const ow2Data = (await ow2Res.json()) as { scrims: Array<{ id: string; game: string }> };
    assert.ok(ow2Data.scrims.some((s) => s.id === created.scrim.id));
    assert.ok(ow2Data.scrims.every((s) => s.game === 'OW2'));

    // 4. Delete scrim log
    const delRes = await fetch(`${baseUrl}/scrims/${created.scrim.id}`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);
  } finally {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  }
});

test('MG-01 Security: CSV formula injection neutralized while numeric streak/rating columns stay numeric', async () => {
  // Unit assertions on escapeCsvCell
  assert.equal(escapeCsvCell("=cmd|'/C calc'!A0"), "'=cmd|'/C calc'!A0");
  assert.equal(escapeCsvCell('+SUM(1,2)'), "\"'+SUM(1,2)\"");
  assert.equal(escapeCsvCell('-2+3'), "'-2+3");
  assert.equal(escapeCsvCell('@HYPERLINK("http://evil.com","x")'), "\"'@HYPERLINK(\"\"http://evil.com\"\",\"\"x\"\")\"");
  assert.equal(escapeCsvCell('  =1+1'), "'  =1+1");
  assert.equal(escapeCsvCell('\t=1+1'), "'\t=1+1");
  assert.equal(escapeCsvCell('\r=1+1'), "\"'\r=1+1\"");
  // Genuine numeric columns must remain pure unquoted numbers
  assert.equal(escapeCsvCell(-3), '-3');
  assert.equal(escapeCsvCell(-1), '-1');
  assert.equal(escapeCsvCell(1912.5), '1912.5');
  assert.equal(escapeCsvCell(0), '0');

  const db = new MeritDatabase(':memory:');
  const app = createApp(db);

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  try {
    // 1. Defense-in-depth: POST /api/players rejects formula-prefixed handle with 400
    const badPlayerRes = await fetch(`${baseUrl}/players`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        handle: "=cmd|'/C calc'!A0",
        city: 'Chennai',
        primaryRole: 'DPS',
        heroPool: ['Tracer'],
      }),
    });
    assert.equal(badPlayerRes.status, 400);

    // 2. Even if a formula-prefixed handle/city/heroPool exists in SQLite, ladder.csv escapes it cleanly
    const formulaPlayer = db.createPlayer({
      handle: "=cmd|'/C calc'!A0",
      city: ' +SUM(1,2)',
      primaryRole: 'Flex',
      heroPool: ['@EXEC'],
    });
    // Assign a negative numeric losing streak (-3) to verify numeric column integrity
    db.db.prepare("UPDATE player_ratings SET streak = -3 WHERE player_id = ? AND game = 'OW2'").run(formulaPlayer.id);

    const csvRes = await fetch(`${baseUrl}/export/ladder.csv?game=OW2`);
    assert.equal(csvRes.status, 200);
    const csvText = await csvRes.text();
    const lines = csvText.trim().split(/\r?\n/);

    const injectedRow = lines.find((line) => line.includes("cmd|'/C calc'!A0"));
    assert.ok(injectedRow, 'Expected formula-handle player row in ladder.csv');
    assert.ok(
      injectedRow.includes(",'=cmd|'/C calc'!A0,"),
      `Handle cell MUST be single-quote escaped, got: ${injectedRow}`
    );
    assert.ok(
      injectedRow.includes("\"' +SUM(1,2)\"") || injectedRow.includes("\"'+SUM(1,2)\""),
      `Formula city MUST be single-quote escaped & RFC-4180 quoted, got: ${injectedRow}`
    );
    assert.ok(injectedRow.endsWith(",'@EXEC"), `HeroPool starting with @ MUST be single-quote escaped, got: ${injectedRow}`);
    // Streak column (index 12) must remain numeric -3, NOT '-3
    assert.ok(injectedRow.includes(',-3,'), `Negative numeric streak MUST stay numeric (-3), got: ${injectedRow}`);
    assert.ok(!injectedRow.includes(",'-3,"), 'Negative numeric streak must NOT be quote-prefixed');

    // Also verify seeded Valorant player VadaPavTracer with streak = -1 stays numeric
    const valCsv = await (await fetch(`${baseUrl}/export/ladder.csv?game=Valorant`)).text();
    const vadaRow = valCsv.trim().split(/\r?\n/).find((l) => l.includes(',VadaPavTracer,'));
    assert.ok(vadaRow && vadaRow.includes(',-1,'), `Expected numeric -1 streak for VadaPavTracer, got: ${vadaRow}`);
  } finally {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  }
});

test('MG-02 Security: POST /api/tryouts rejects javascript: and data: XSS VOD URLs with HTTP 400', async () => {
  const db = new MeritDatabase(':memory:');
  const app = createApp(db);

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  try {
    const maliciousUrls = [
      'javascript:alert(1)',
      'JAVASCRIPT:alert(document.cookie)',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:msgbox(1)',
    ];

    for (const badUrl of maliciousUrls) {
      const res = await fetch(`${baseUrl}/tryouts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          playerHandle: 'SafePlayer1',
          city: 'Bengaluru',
          game: 'OW2',
          role: 'DPS',
          heroPool: ['Tracer'],
          vodUrl: badUrl,
          vodTitle: 'XSS Probe VOD',
        }),
      });
      assert.equal(res.status, 400, `Malicious vodUrl "${badUrl}" MUST be rejected with HTTP 400`);
    }

    // Valid https:// VOD URL succeeds
    const okRes = await fetch(`${baseUrl}/tryouts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        playerHandle: 'SafePlayer1',
        city: 'Bengaluru',
        game: 'OW2',
        role: 'DPS',
        heroPool: ['Tracer'],
        vodUrl: 'https://youtu.be/legit-vod-abc',
        vodTitle: 'Legit Ilios POV',
      }),
    });
    assert.equal(okRes.status, 201);

    // Defense-in-depth serializer strips non-http(s) URLs even if already in SQLite
    const sanitized = sanitizeTryoutForView(
      {
        id: 'try-xss',
        candidateCode: 'TR-XSS',
        playerId: null,
        playerHandle: 'SafePlayer1',
        city: 'Chennai',
        regionTag: 'IND-SOUTH',
        isNri: 0,
        pastOrgs: 'Independent',
        discordTag: '',
        game: 'OW2',
        role: 'DPS',
        heroPoolJson: '["Tracer"]',
        vodUrl: 'javascript:alert(1)',
        vodTitle: 'Corrupted Row',
        durationSec: 600,
        submittedAt: new Date().toISOString(),
        revealedAt: null,
      },
      []
    );
    assert.equal(sanitized.vodUrl, '');
  } finally {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  }
});

test('MG-03 Security: Blind reviewer token guard blocks Sybil unlocks, mixed-case dedup, and 35+ collision-free codes', async () => {
  const db = new MeritDatabase(':memory:');
  const app = createApp(db, undefined, {
    reviewerTokens: {
      Coach_Tarun: 'merit-pin-tarun-99',
    },
  });

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  try {
    // 1. Unauthenticated Sybil attempt to unlock TR-409 is blocked with 401
    const sybilRes = await fetch(`${baseUrl}/tryouts/try-409/reviews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reviewerAlias: 'FakeSybilCoach',
        mechanics: 9,
        positioning: 9,
        commsTiming: 9,
        ultEconomy: 9,
        adaptability: 9,
        summary: 'Sybil attempt without pre-provisioned token.',
      }),
    });
    assert.equal(sybilRes.status, 401);

    // 2. TR-409 MUST still be BLIND_LOCKED and refused 403 on Discord announce
    const blindGuardRes = await fetch(`${baseUrl}/discord/embed-preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'tryout_reveal', candidateCode: 'TR-409' }),
    });
    assert.equal(blindGuardRes.status, 403);

    // 3. Valid reviewer token unlocks TR-409
    const authedRes = await fetch(`${baseUrl}/tryouts/try-409/reviews`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Reviewer-Token': 'merit-pin-tarun-99',
      },
      body: JSON.stringify({
        reviewerAlias: 'Coach_Tarun',
        mechanics: 9.2,
        positioning: 9.0,
        commsTiming: 9.1,
        ultEconomy: 8.9,
        adaptability: 9.3,
        summary: 'Authenticated blind evaluation unlocked cleanly.',
      }),
    });
    assert.equal(authedRes.status, 201);

    // 4. Mixed-case duplicate alias is rejected atomically
    const mixedCaseDup = await fetch(`${baseUrl}/tryouts/try-409/reviews`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Reviewer-Token': 'merit-pin-tarun-99',
      },
      body: JSON.stringify({
        reviewerAlias: 'cOaCh_tArUn',
        mechanics: 8,
        positioning: 8,
        commsTiming: 8,
        ultEconomy: 8,
        adaptability: 8,
        summary: 'Mixed case duplicate check.',
      }),
    });
    assert.equal(mixedCaseDup.status, 400);

    // 5. Collision-free candidate codes across 35 rapid submissions (no Birthday Paradox 500)
    const codes = new Set<string>();
    for (let i = 0; i < 35; i++) {
      const tr = db.createTryout({
        playerHandle: `Grinder${i}`,
        city: 'Chennai',
        game: 'OW2',
        role: 'Tank',
        heroPool: ['Wrecking Ball'],
        vodUrl: `https://youtu.be/vod-batch-${i}`,
        vodTitle: `Batch VOD #${i}`,
      });
      assert.ok(tr.candidateCode.startsWith('TR-'));
      assert.ok(!codes.has(tr.candidateCode), `Duplicate candidate code generated: ${tr.candidateCode}`);
      codes.add(tr.candidateCode);
    }
    assert.equal(codes.size, 35);
  } finally {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  }
});

test('MG-04 Security: Discord webhook URL validation, allowed_mentions suppression, and strict CORS origin policy', async () => {
  const validToken = 'abcdefghijklmnopqrstuvwxyz0123456789_ABC';
  assert.equal(
    isAllowedDiscordWebhookUrl(`https://discord.com/api/webhooks/123456789012345678/${validToken}`),
    true
  );
  assert.equal(
    isAllowedDiscordWebhookUrl(`https://discord.com/api/v10/webhooks/123456789012345678/${validToken}?wait=true`),
    true
  );
  assert.equal(
    isAllowedDiscordWebhookUrl(`https://discordapp.com/api/webhooks/123456789012345678/${validToken}?thread_id=987654321098765432`),
    true
  );
  // Disallowed SSRF / credential / subpath / scheme / query attempts
  assert.equal(
    isAllowedDiscordWebhookUrl(`http://discord.com/api/webhooks/123456789012345678/${validToken}`),
    false
  );
  assert.equal(
    isAllowedDiscordWebhookUrl(`https://evil.example/api/webhooks/123456789012345678/${validToken}`),
    false
  );
  assert.equal(
    isAllowedDiscordWebhookUrl(`https://user:pass@discord.com/api/webhooks/123456789012345678/${validToken}`),
    false
  );
  assert.equal(
    isAllowedDiscordWebhookUrl(`https://discord.com/api/webhooks/123456789012345678/${validToken}/messages/1`),
    false
  );
  assert.equal(
    isAllowedDiscordWebhookUrl(`https://discord.com/api/webhooks/123456789012345678/${validToken}?evil=1`),
    false
  );

  const db = new MeritDatabase(':memory:');
  const app = createApp(db);

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  try {
    // 1. Embed payloads always enforce allowed_mentions: { parse: [] } to block @everyone ping injection
    const pugEmbedRes = await fetch(`${baseUrl}/discord/embed-preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'balanced_pug', game: 'OW2', mapName: '@everyone Ilios' }),
    });
    assert.equal(pugEmbedRes.status, 200);
    const pugEmbed = (await pugEmbedRes.json()) as {
      payload: { allowed_mentions?: { parse: string[] } };
    };
    assert.deepEqual(pugEmbed.payload.allowed_mentions, { parse: [] });

    // 2. Disallowed webhook URL rejected with 400
    const badWebhookRes = await fetch(`${baseUrl}/discord/announce`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'ladder_top5',
        game: 'OW2',
        webhookUrl: `https://evil.example/api/webhooks/123456789012345678/${validToken}`,
      }),
    });
    assert.equal(badWebhookRes.status, 400);

    // 3. Disallowed cross-origin request blocked with 403 and no Access-Control-Allow-Origin header
    const evilCorsRes = await fetch(`${baseUrl}/discord/announce`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://evil-site.example',
      },
      body: JSON.stringify({ type: 'ladder_top5', game: 'OW2', dryRun: true }),
    });
    assert.equal(evilCorsRes.status, 403);
    assert.equal(evilCorsRes.headers.get('access-control-allow-origin'), null);

    // 4. Localhost Vite dev origin permitted
    const localCorsRes = await fetch(`${baseUrl}/health`, {
      headers: { Origin: 'http://127.0.0.1:5178' },
    });
    assert.equal(localCorsRes.status, 200);
    assert.equal(localCorsRes.headers.get('access-control-allow-origin'), 'http://127.0.0.1:5178');
  } finally {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  }
});

test('MG-07 Integrity: POST /api/pugs/commit rejects duplicate/overlapping playerIds & rolls back atomically on error', async () => {
  const db = new MeritDatabase(':memory:');
  const app = createApp(db);

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  try {
    const beforeP1 = db.getPlayerRating('plr-01', 'OW2')!.rating;
    const beforeP2 = db.getPlayerRating('plr-02', 'OW2')!.rating;
    const beforeP3 = db.getPlayerRating('plr-03', 'OW2')!.rating;
    const historyBefore = db.listPugHistory('OW2').length;

    // 1. Overlapping player across Team A and Team B -> HTTP 400
    const overlapRes = await fetch(`${baseUrl}/pugs/commit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        game: 'OW2',
        mapName: 'Ilios',
        teamAIds: ['plr-01', 'plr-02'],
        teamBIds: ['plr-01', 'plr-03'],
        winner: 'A',
      }),
    });
    assert.equal(overlapRes.status, 400);

    // 2. Duplicate player within Team A -> HTTP 400
    const dupTeamRes = await fetch(`${baseUrl}/pugs/commit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        game: 'OW2',
        mapName: 'Ilios',
        teamAIds: ['plr-01', 'plr-01'],
        teamBIds: ['plr-02', 'plr-03'],
        winner: 'A',
      }),
    });
    assert.equal(dupTeamRes.status, 400);

    // 3. Unequal team sizes -> HTTP 400
    const unequalRes = await fetch(`${baseUrl}/pugs/commit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        game: 'OW2',
        mapName: 'Ilios',
        teamAIds: ['plr-01', 'plr-02'],
        teamBIds: ['plr-03', 'plr-04', 'plr-05'],
        winner: 'A',
      }),
    });
    assert.equal(unequalRes.status, 400);

    // 4. Unknown player mixed with valid players -> HTTP 400 and atomic rollback leaves ALL ratings untouched
    const missingPlayerRes = await fetch(`${baseUrl}/pugs/commit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        game: 'OW2',
        mapName: 'Ilios',
        teamAIds: ['plr-01', 'plr-does-not-exist'],
        teamBIds: ['plr-02', 'plr-03'],
        winner: 'A',
      }),
    });
    assert.equal(missingPlayerRes.status, 400);

    assert.equal(db.getPlayerRating('plr-01', 'OW2')!.rating, beforeP1);
    assert.equal(db.getPlayerRating('plr-02', 'OW2')!.rating, beforeP2);
    assert.equal(db.getPlayerRating('plr-03', 'OW2')!.rating, beforeP3);
    assert.equal(db.listPugHistory('OW2').length, historyBefore);
  } finally {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  }
});

test('MG-06 & MG-09 Integrity: Scrim whitespace/map/0-0 validation, SQLite CHECKs, exact >50 KPI summary & clean draw math', async () => {
  const db = new MeritDatabase(':memory:');
  const app = createApp(db);

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  try {
    // 1. Whitespace-only strings rejected with 400 (trim-before-min)
    const wsRes = await fetch(`${baseUrl}/scrims`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        game: 'OW2',
        opponent: '    ',
        mapName: 'Ilios',
        scoreUs: 2,
        scoreThem: 1,
        mvp: '   ',
        keyMistake: '     ',
        nextScrimDrill: '     ',
      }),
    });
    assert.equal(wsRes.status, 400);

    // 2. Cross-game invalid map rejected with 400 (Ascent is Valorant, not OW2)
    const badMapRes = await fetch(`${baseUrl}/scrims`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        game: 'OW2',
        opponent: 'Mumbai Flashpoint',
        mapName: 'Ascent',
        scoreUs: 2,
        scoreThem: 1,
        mvp: 'KaveriBall',
        keyMistake: 'Late peel on point.',
        nextScrimDrill: 'Practice peel timing.',
      }),
    });
    assert.equal(badMapRes.status, 400);

    // 3. Empty 0-0 scorecard rejected with 400
    const zeroScoreRes = await fetch(`${baseUrl}/scrims`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        game: 'OW2',
        opponent: 'Mumbai Flashpoint',
        mapName: 'Ilios',
        scoreUs: 0,
        scoreThem: 0,
        mvp: 'KaveriBall',
        keyMistake: 'No rounds played.',
        nextScrimDrill: 'Play actual map.',
      }),
    });
    assert.equal(zeroScoreRes.status, 400);

    // 4. SQLite CHECK constraint blocks inconsistent score/result directly at DB layer
    assert.throws(() => {
      db.db
        .prepare(
          `INSERT INTO scrim_logs (id, game, opponent, map_name, score_us, score_them, result, mvp, key_mistake, next_scrim_drill, coach_author, created_at)
           VALUES ('bad-check', 'OW2', 'Squad', 'Ilios', 1, 3, 'WIN', 'MVP', 'Mistake text', 'Drill text', 'Coach', '2026-01-01T00:00:00Z')`
        )
        .run();
    }, /CHECK constraint failed/i);

    // 5. Log 55 more OW2 scrims (30W, 20L, 5D) on top of 1 seeded OW2 WIN => 56 total (31W, 20L, 5D)
    for (let i = 0; i < 30; i++) {
      db.addScrimLog({
        game: 'OW2',
        opponent: `WinOpp ${i}`,
        mapName: 'Ilios',
        scoreUs: 3,
        scoreThem: 1,
        mvp: 'KaveriBall',
        keyMistake: 'Minor stagger on point 2.',
        nextScrimDrill: 'Clean regroup callout.',
      });
    }
    for (let i = 0; i < 20; i++) {
      db.addScrimLog({
        game: 'OW2',
        opponent: `LossOpp ${i}`,
        mapName: "King's Row",
        scoreUs: 1,
        scoreThem: 3,
        mvp: 'FilterKaapiAna',
        keyMistake: 'Overextended past Hotel choke.',
        nextScrimDrill: 'Hold corners until Tank arrives.',
      });
    }
    for (let i = 0; i < 5; i++) {
      db.addScrimLog({
        game: 'OW2',
        opponent: `DrawOpp ${i}`,
        mapName: 'Dorado',
        scoreUs: 2,
        scoreThem: 2,
        mvp: 'VadaPavTracer',
        keyMistake: 'Split focus during OT push.',
        nextScrimDrill: 'Sync 3-2-1 dive target focus.',
      });
    }

    const res = await fetch(`${baseUrl}/scrims?game=OW2`);
    assert.equal(res.status, 200);
    const data = (await res.json()) as {
      scrims: Array<{ id: string }>;
      summary: {
        total: number;
        wins: number;
        losses: number;
        draws: number;
        decided: number;
        winRate: number;
        truncated: boolean;
      };
    };

    assert.equal(data.scrims.length, 50, 'List payload remains bounded at LIMIT 50');
    assert.equal(data.summary.total, 56, 'Summary total MUST reflect exact SQLite row count (>50)');
    assert.equal(data.summary.wins, 31);
    assert.equal(data.summary.losses, 20);
    assert.equal(data.summary.draws, 5);
    assert.equal(data.summary.decided, 51);
    assert.equal(
      data.summary.winRate,
      Math.round((31 / 51) * 100),
      'Win rate MUST exclude draws from the loss denominator (31 / 51 = 61%)'
    );
    assert.equal(data.summary.truncated, true);
  } finally {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  }
});
