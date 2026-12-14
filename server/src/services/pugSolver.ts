import type { GameTitle, PlayerRole, PugCandidate, PugSolveResult, PugSplitOption } from '../types.js';
import { predictTeamWinProbability } from './glicko2.js';

interface RoleTarget {
  Tank: number;
  DPS: number;
  Support: number;
}

function getIdealRoleTarget(game: GameTitle, teamSize: number): RoleTarget {
  if (game === 'Marvel Rivals' && teamSize === 6) {
    return { Tank: 2, DPS: 2, Support: 2 };
  }
  if (game === 'OW2' && teamSize === 5) {
    return { Tank: 1, DPS: 2, Support: 2 };
  }
  if (game === 'Valorant' && teamSize === 5) {
    // Vanguard/Initiator/Controller/Sentinel mapped to Tank(1)/DPS(2)/Support(2)
    return { Tank: 1, DPS: 2, Support: 2 };
  }
  const tank = Math.max(1, Math.round(teamSize * 0.25));
  const support = Math.max(1, Math.round(teamSize * 0.35));
  const dps = Math.max(1, teamSize - tank - support);
  return { Tank: tank, DPS: dps, Support: support };
}

function countRoles(team: PugCandidate[]): Record<PlayerRole, number> {
  const counts: Record<PlayerRole, number> = { Tank: 0, DPS: 0, Support: 0, Flex: 0 };
  for (const p of team) {
    counts[p.primaryRole] += 1;
  }
  return counts;
}

/**
 * Computes a role mismatch penalty for a single team against ideal composition,
 * allowing Flex players and secondary roles to soften gaps realistically.
 */
function teamRolePenalty(team: PugCandidate[], target: RoleTarget): number {
  const counts = countRoles(team);
  let flexPool = counts.Flex;
  let penalty = 0;

  const roles: Array<'Tank' | 'DPS' | 'Support'> = ['Tank', 'DPS', 'Support'];
  for (const role of roles) {
    const have = counts[role];
    const want = target[role];
    if (have < want) {
      let deficit = want - have;
      // Flex covers missing slots first
      const flexCovered = Math.min(deficit, flexPool);
      deficit -= flexCovered;
      flexPool -= flexCovered;

      // Secondary role players cover partial deficit with tiny penalty
      if (deficit > 0) {
        const secAvailable = team.filter((p) => p.primaryRole !== role && p.secondaryRole === role).length;
        const secCovered = Math.min(deficit, secAvailable);
        deficit -= secCovered;
        penalty += secCovered * 10;
      }

      penalty += deficit * 45;
    } else if (have > want + 1) {
      penalty += (have - (want + 1)) * 22;
    }
  }

  return penalty;
}

function topCarrySpreadPenalty(teamA: PugCandidate[], teamB: PugCandidate[]): number {
  const maxA = Math.max(...teamA.map((p) => p.rating));
  const maxB = Math.max(...teamB.map((p) => p.rating));
  const minA = Math.min(...teamA.map((p) => p.rating));
  const minB = Math.min(...teamB.map((p) => p.rating));
  return Math.abs(maxA - maxB) * 0.18 + Math.abs(minA - minB) * 0.12;
}

/**
 * Exact combinatorial role-aware PUG solver.
 * Fixes player[0] in Team A to eliminate mirror duplicates:
 * - For 10 players (5v5): C(9, 4) = 126 splits
 * - For 12 players (6v6): C(11, 5) = 462 splits
 */
export function solveBalancedPug(candidates: PugCandidate[], game: GameTitle): PugSolveResult {
  if (candidates.length < 4 || candidates.length % 2 !== 0 || candidates.length > 14) {
    throw new Error('PUG solver requires an even lobby size between 4 and 14 players (recommended: 10 or 12).');
  }

  const n = candidates.length;
  const teamSize = n / 2;
  const target = getIdealRoleTarget(game, teamSize);

  const scoredSplits: Array<{ cost: number; split: PugSplitOption }> = [];
  const chosenIndices: number[] = [0]; // Pin player 0 to Team A to avoid symmetric duplicates

  function backtrack(startIdx: number) {
    if (chosenIndices.length === teamSize) {
      const inA = new Set(chosenIndices);
      const teamA: PugCandidate[] = [];
      const teamB: PugCandidate[] = [];
      for (let i = 0; i < n; i++) {
        if (inA.has(i)) teamA.push(candidates[i]);
        else teamB.push(candidates[i]);
      }

      const pred = predictTeamWinProbability(teamA, teamB);
      const ratingDelta = Math.round(Math.abs(pred.avgA - pred.avgB) * 100) / 100;
      const rolePenA = teamRolePenalty(teamA, target);
      const rolePenB = teamRolePenalty(teamB, target);
      const totalRolePenalty = rolePenA + rolePenB;
      const carryPenalty = topCarrySpreadPenalty(teamA, teamB);

      // Weighted objective: prioritize tight Glicko-2 delta + healthy role balance + carry parity
      const cost = ratingDelta * 2.4 + totalRolePenalty * 1.15 + carryPenalty;

      const roleScore = Math.max(0, Math.round((100 - totalRolePenalty * 0.65) * 10) / 10);
      const fairnessIndex = Math.max(
        1,
        Math.min(100, Math.round((100 - ratingDelta * 0.45 - totalRolePenalty * 0.25) * 10) / 10)
      );

      scoredSplits.push({
        cost,
        split: {
          teamA: [...teamA].sort((a, b) => b.rating - a.rating),
          teamB: [...teamB].sort((a, b) => b.rating - a.rating),
          avgRatingA: pred.avgA,
          avgRatingB: pred.avgB,
          ratingDelta,
          winProbA: pred.winProbA,
          winProbB: pred.winProbB,
          roleScore,
          fairnessIndex,
          roleCoverageA: countRoles(teamA),
          roleCoverageB: countRoles(teamB),
        },
      });
      return;
    }

    const remainingNeeded = teamSize - chosenIndices.length;
    for (let i = startIdx; i <= n - remainingNeeded; i++) {
      chosenIndices.push(i);
      backtrack(i + 1);
      chosenIndices.pop();
    }
  }

  backtrack(1);
  scoredSplits.sort((a, b) => a.cost - b.cost);

  return {
    game,
    teamSize,
    bestSplit: scoredSplits[0].split,
    alternatives: scoredSplits.slice(1, 4).map((s) => s.split),
    evaluatedSplits: scoredSplits.length,
  };
}
