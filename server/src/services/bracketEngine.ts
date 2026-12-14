import type {
  BracketFormat,
  GameTitle,
  Tournament,
  TournamentMatch,
  TournamentTeam,
} from '../types.js';

/**
 * Generates an 8-team Single-Elimination or Double-Elimination tournament bracket
 * with standard esports seeding (1v8, 4v5, 2v7, 3v6).
 */
export function createTournamentBracket(params: {
  id: string;
  name: string;
  game: GameTitle;
  format: BracketFormat;
  teams: TournamentTeam[];
}): Tournament {
  if (params.teams.length !== 8) {
    throw new Error('Weekend Cup bracket requires exactly 8 seeded teams.');
  }

  const sorted = [...params.teams].sort((a, b) => a.seed - b.seed);
  const seedPairings: Array<[number, number]> = [
    [0, 7], // 1 vs 8
    [3, 4], // 4 vs 5
    [1, 6], // 2 vs 7
    [2, 5], // 3 vs 6
  ];

  const matches: TournamentMatch[] = [];

  if (params.format === 'SINGLE_ELIM') {
    // 4 Quarterfinals -> 2 Semifinals -> 1 Grand Final
    for (let i = 0; i < 4; i++) {
      const [idxA, idxB] = seedPairings[i];
      matches.push({
        id: `QF-${i + 1}`,
        bracket: 'UPPER',
        round: 1,
        slot: i + 1,
        label: `Quarterfinal ${i + 1}`,
        teamAId: sorted[idxA].id,
        teamBId: sorted[idxB].id,
        scoreA: 0,
        scoreB: 0,
        bestOf: 3,
        winnerId: null,
        loserId: null,
        status: 'READY',
        nextWinMatchId: i < 2 ? 'SF-1' : 'SF-2',
        nextWinSlot: i % 2 === 0 ? 'A' : 'B',
        nextLoseMatchId: null,
        nextLoseSlot: null,
        completedAt: null,
      });
    }

    matches.push(
      {
        id: 'SF-1',
        bracket: 'UPPER',
        round: 2,
        slot: 1,
        label: 'Semifinal 1',
        teamAId: null,
        teamBId: null,
        scoreA: 0,
        scoreB: 0,
        bestOf: 3,
        winnerId: null,
        loserId: null,
        status: 'PENDING',
        nextWinMatchId: 'GF-1',
        nextWinSlot: 'A',
        nextLoseMatchId: null,
        nextLoseSlot: null,
        completedAt: null,
      },
      {
        id: 'SF-2',
        bracket: 'UPPER',
        round: 2,
        slot: 2,
        label: 'Semifinal 2',
        teamAId: null,
        teamBId: null,
        scoreA: 0,
        scoreB: 0,
        bestOf: 3,
        winnerId: null,
        loserId: null,
        status: 'PENDING',
        nextWinMatchId: 'GF-1',
        nextWinSlot: 'B',
        nextLoseMatchId: null,
        nextLoseSlot: null,
        completedAt: null,
      },
      {
        id: 'GF-1',
        bracket: 'GRAND_FINAL',
        round: 3,
        slot: 1,
        label: 'Grand Final (BO5)',
        teamAId: null,
        teamBId: null,
        scoreA: 0,
        scoreB: 0,
        bestOf: 5,
        winnerId: null,
        loserId: null,
        status: 'PENDING',
        nextWinMatchId: null,
        nextWinSlot: null,
        nextLoseMatchId: null,
        nextLoseSlot: null,
        completedAt: null,
      }
    );
  } else {
    // 8-team Double Elimination (14 matches)
    // Upper Quarterfinals -> Upper Semis -> Upper Final -> Grand Final
    // Lower R1 (2) -> Lower R2 (2) -> Lower Semi (1) -> Lower Final (1) -> Grand Final
    for (let i = 0; i < 4; i++) {
      const [idxA, idxB] = seedPairings[i];
      matches.push({
        id: `UQ-${i + 1}`,
        bracket: 'UPPER',
        round: 1,
        slot: i + 1,
        label: `Upper QF ${i + 1}`,
        teamAId: sorted[idxA].id,
        teamBId: sorted[idxB].id,
        scoreA: 0,
        scoreB: 0,
        bestOf: 3,
        winnerId: null,
        loserId: null,
        status: 'READY',
        nextWinMatchId: i < 2 ? 'US-1' : 'US-2',
        nextWinSlot: i % 2 === 0 ? 'A' : 'B',
        nextLoseMatchId: i < 2 ? 'LR1-1' : 'LR1-2',
        nextLoseSlot: i % 2 === 0 ? 'A' : 'B',
        completedAt: null,
      });
    }

    matches.push(
      {
        id: 'US-1',
        bracket: 'UPPER',
        round: 2,
        slot: 1,
        label: 'Upper Semi 1',
        teamAId: null,
        teamBId: null,
        scoreA: 0,
        scoreB: 0,
        bestOf: 3,
        winnerId: null,
        loserId: null,
        status: 'PENDING',
        nextWinMatchId: 'UF-1',
        nextWinSlot: 'A',
        nextLoseMatchId: 'LR2-2',
        nextLoseSlot: 'A',
        completedAt: null,
      },
      {
        id: 'US-2',
        bracket: 'UPPER',
        round: 2,
        slot: 2,
        label: 'Upper Semi 2',
        teamAId: null,
        teamBId: null,
        scoreA: 0,
        scoreB: 0,
        bestOf: 3,
        winnerId: null,
        loserId: null,
        status: 'PENDING',
        nextWinMatchId: 'UF-1',
        nextWinSlot: 'B',
        nextLoseMatchId: 'LR2-1',
        nextLoseSlot: 'A',
        completedAt: null,
      },
      {
        id: 'UF-1',
        bracket: 'UPPER',
        round: 3,
        slot: 1,
        label: 'Upper Final',
        teamAId: null,
        teamBId: null,
        scoreA: 0,
        scoreB: 0,
        bestOf: 3,
        winnerId: null,
        loserId: null,
        status: 'PENDING',
        nextWinMatchId: 'GF-1',
        nextWinSlot: 'A',
        nextLoseMatchId: 'LF-1',
        nextLoseSlot: 'A',
        completedAt: null,
      },
      // Lower Bracket
      {
        id: 'LR1-1',
        bracket: 'LOWER',
        round: 1,
        slot: 1,
        label: 'Lower R1-A',
        teamAId: null,
        teamBId: null,
        scoreA: 0,
        scoreB: 0,
        bestOf: 3,
        winnerId: null,
        loserId: null,
        status: 'PENDING',
        nextWinMatchId: 'LR2-1',
        nextWinSlot: 'B',
        nextLoseMatchId: null,
        nextLoseSlot: null,
        completedAt: null,
      },
      {
        id: 'LR1-2',
        bracket: 'LOWER',
        round: 1,
        slot: 2,
        label: 'Lower R1-B',
        teamAId: null,
        teamBId: null,
        scoreA: 0,
        scoreB: 0,
        bestOf: 3,
        winnerId: null,
        loserId: null,
        status: 'PENDING',
        nextWinMatchId: 'LR2-2',
        nextWinSlot: 'B',
        nextLoseMatchId: null,
        nextLoseSlot: null,
        completedAt: null,
      },
      {
        id: 'LR2-1',
        bracket: 'LOWER',
        round: 2,
        slot: 1,
        label: 'Lower R2-A',
        teamAId: null,
        teamBId: null,
        scoreA: 0,
        scoreB: 0,
        bestOf: 3,
        winnerId: null,
        loserId: null,
        status: 'PENDING',
        nextWinMatchId: 'LS-1',
        nextWinSlot: 'A',
        nextLoseMatchId: null,
        nextLoseSlot: null,
        completedAt: null,
      },
      {
        id: 'LR2-2',
        bracket: 'LOWER',
        round: 2,
        slot: 2,
        label: 'Lower R2-B',
        teamAId: null,
        teamBId: null,
        scoreA: 0,
        scoreB: 0,
        bestOf: 3,
        winnerId: null,
        loserId: null,
        status: 'PENDING',
        nextWinMatchId: 'LS-1',
        nextWinSlot: 'B',
        nextLoseMatchId: null,
        nextLoseSlot: null,
        completedAt: null,
      },
      {
        id: 'LS-1',
        bracket: 'LOWER',
        round: 3,
        slot: 1,
        label: 'Lower Semi',
        teamAId: null,
        teamBId: null,
        scoreA: 0,
        scoreB: 0,
        bestOf: 3,
        winnerId: null,
        loserId: null,
        status: 'PENDING',
        nextWinMatchId: 'LF-1',
        nextWinSlot: 'B',
        nextLoseMatchId: null,
        nextLoseSlot: null,
        completedAt: null,
      },
      {
        id: 'LF-1',
        bracket: 'LOWER',
        round: 4,
        slot: 1,
        label: 'Lower Final',
        teamAId: null,
        teamBId: null,
        scoreA: 0,
        scoreB: 0,
        bestOf: 3,
        winnerId: null,
        loserId: null,
        status: 'PENDING',
        nextWinMatchId: 'GF-1',
        nextWinSlot: 'B',
        nextLoseMatchId: null,
        nextLoseSlot: null,
        completedAt: null,
      },
      {
        id: 'GF-1',
        bracket: 'GRAND_FINAL',
        round: 5,
        slot: 1,
        label: 'Grand Final (BO5)',
        teamAId: null,
        teamBId: null,
        scoreA: 0,
        scoreB: 0,
        bestOf: 5,
        winnerId: null,
        loserId: null,
        status: 'PENDING',
        nextWinMatchId: null,
        nextWinSlot: null,
        nextLoseMatchId: null,
        nextLoseSlot: null,
        completedAt: null,
      }
    );
  }

  return {
    id: params.id,
    name: params.name,
    game: params.game,
    format: params.format,
    status: 'ACTIVE',
    championTeamId: null,
    teams: sorted,
    matches,
    createdAt: new Date().toISOString(),
  };
}

export function reportBracketMatchScore(
  tournament: Tournament,
  matchId: string,
  scoreA: number,
  scoreB: number
): {
  tournament: Tournament;
  match: TournamentMatch;
  winnerTeam: TournamentTeam;
  loserTeam: TournamentTeam;
} {
  if (scoreA === scoreB) {
    throw new Error('Tournament matches cannot end in a tie.');
  }
  if (scoreA < 0 || scoreB < 0) {
    throw new Error('Scores must be non-negative.');
  }

  const nextMatches = tournament.matches.map((m) => ({ ...m }));
  const target = nextMatches.find((m) => m.id === matchId);
  if (!target) {
    throw new Error(`Match ${matchId} not found.`);
  }
  if (!target.teamAId || !target.teamBId) {
    throw new Error(`Match ${matchId} does not have both teams assigned yet.`);
  }
  if (target.status === 'COMPLETED') {
    throw new Error(`Match ${matchId} is already completed.`);
  }

  const winnerId = scoreA > scoreB ? target.teamAId : target.teamBId;
  const loserId = scoreA > scoreB ? target.teamBId : target.teamAId;
  const now = new Date().toISOString();

  target.scoreA = scoreA;
  target.scoreB = scoreB;
  target.winnerId = winnerId;
  target.loserId = loserId;
  target.status = 'COMPLETED';
  target.completedAt = now;

  // Advance winner
  if (target.nextWinMatchId && target.nextWinSlot) {
    const nextWin = nextMatches.find((m) => m.id === target.nextWinMatchId);
    if (nextWin) {
      if (target.nextWinSlot === 'A') nextWin.teamAId = winnerId;
      else nextWin.teamBId = winnerId;
      if (nextWin.teamAId && nextWin.teamBId && nextWin.status === 'PENDING') {
        nextWin.status = 'READY';
      }
    }
  }

  // Drop loser in Double Elimination
  if (target.nextLoseMatchId && target.nextLoseSlot) {
    const nextLose = nextMatches.find((m) => m.id === target.nextLoseMatchId);
    if (nextLose) {
      if (target.nextLoseSlot === 'A') nextLose.teamAId = loserId;
      else nextLose.teamBId = loserId;
      if (nextLose.teamAId && nextLose.teamBId && nextLose.status === 'PENDING') {
        nextLose.status = 'READY';
      }
    }
  }

  const isGrandFinal = target.bracket === 'GRAND_FINAL';
  const updatedTournament: Tournament = {
    ...tournament,
    matches: nextMatches,
    status: isGrandFinal ? 'COMPLETED' : tournament.status,
    championTeamId: isGrandFinal ? winnerId : tournament.championTeamId,
  };

  const winnerTeam = tournament.teams.find((t) => t.id === winnerId)!;
  const loserTeam = tournament.teams.find((t) => t.id === loserId)!;

  return {
    tournament: updatedTournament,
    match: target,
    winnerTeam,
    loserTeam,
  };
}
