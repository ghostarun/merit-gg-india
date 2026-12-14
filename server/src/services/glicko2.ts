/**
 * Authentic Mark Glickman Glicko-2 Rating System Engine
 * Reference: http://www.glicko.net/glicko/glicko2.pdf
 */

export const GLICKO2_SCALE = 173.7178;
export const DEFAULT_RATING = 1500;
export const DEFAULT_RD = 350;
export const DEFAULT_VOLATILITY = 0.06;
export const SYSTEM_TAU = 0.5;
const CONVERGENCE_EPSILON = 0.000001;

export interface Glicko2Rating {
  rating: number;
  rd: number;
  volatility: number;
}

export interface Glicko2MatchResult {
  opponentRating: number;
  opponentRd: number;
  score: number; // 1 = win, 0.5 = draw, 0 = loss
}

export interface Glicko2UpdateOutput extends Glicko2Rating {
  ratingDelta: number;
  rdDelta: number;
  expectedScore: number;
}

export function toGlicko2Scale(rating: number, rd: number): { mu: number; phi: number } {
  return {
    mu: (rating - DEFAULT_RATING) / GLICKO2_SCALE,
    phi: rd / GLICKO2_SCALE,
  };
}

export function fromGlicko2Scale(mu: number, phi: number): { rating: number; rd: number } {
  return {
    rating: DEFAULT_RATING + GLICKO2_SCALE * mu,
    rd: GLICKO2_SCALE * phi,
  };
}

export function g(phi: number): number {
  return 1 / Math.sqrt(1 + (3 * phi * phi) / (Math.PI * Math.PI));
}

export function expectedOutcome(mu: number, muOpponent: number, phiOpponent: number): number {
  return 1 / (1 + Math.exp(-g(phiOpponent) * (mu - muOpponent)));
}

/**
 * Computes new Glicko-2 rating, RD, and volatility for a player after a rating period
 * containing one or more matches. If `matches` is empty, only RD increases due to inactivity.
 */
export function updateGlicko2Rating(
  player: Glicko2Rating,
  matches: Glicko2MatchResult[],
  tau: number = SYSTEM_TAU
): Glicko2UpdateOutput {
  const { mu, phi } = toGlicko2Scale(player.rating, player.rd);
  const sigma = Math.max(0.01, player.volatility);

  if (matches.length === 0) {
    const phiStar = Math.sqrt(phi * phi + sigma * sigma);
    const { rating, rd } = fromGlicko2Scale(mu, phiStar);
    const clampedRd = Math.min(DEFAULT_RD, Math.max(30, rd));
    return {
      rating: round2(rating),
      rd: round2(clampedRd),
      volatility: round6(sigma),
      ratingDelta: 0,
      rdDelta: round2(clampedRd - player.rd),
      expectedScore: 0.5,
    };
  }

  let vInv = 0;
  let deltaSum = 0;
  let expectedSum = 0;

  for (const match of matches) {
    const opp = toGlicko2Scale(match.opponentRating, match.opponentRd);
    const gPhi = g(opp.phi);
    const E = expectedOutcome(mu, opp.mu, opp.phi);
    vInv += gPhi * gPhi * E * (1 - E);
    deltaSum += gPhi * (match.score - E);
    expectedSum += E;
  }

  const v = 1 / Math.max(vInv, 1e-12);
  const delta = v * deltaSum;

  // Step 5: Compute new volatility sigma' via Illinois algorithm
  const a = Math.log(sigma * sigma);
  const f = (x: number): number => {
    const ex = Math.exp(x);
    const denom = phi * phi + v + ex;
    const part1 = (ex * (delta * delta - phi * phi - v - ex)) / (2 * denom * denom);
    const part2 = (x - a) / (tau * tau);
    return part1 - part2;
  };

  let A = a;
  let B: number;
  if (delta * delta > phi * phi + v) {
    B = Math.log(delta * delta - phi * phi - v);
  } else {
    let k = 1;
    while (f(a - k * tau) < 0 && k < 100) {
      k += 1;
    }
    B = a - k * tau;
  }

  let fA = f(A);
  let fB = f(B);
  let guard = 0;
  while (Math.abs(B - A) > CONVERGENCE_EPSILON && guard < 100) {
    guard += 1;
    const C = A + ((A - B) * fA) / (fB - fA);
    const fC = f(C);
    if (fC * fB <= 0) {
      A = B;
      fA = fB;
    } else {
      fA = fA / 2;
    }
    B = C;
    fB = fC;
  }

  const sigmaPrime = Math.exp(A / 2);

  // Step 6 & 7: Update phi* -> phi' and mu'
  const phiStar = Math.sqrt(phi * phi + sigmaPrime * sigmaPrime);
  const phiPrime = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  const muPrime = mu + phiPrime * phiPrime * deltaSum;

  const converted = fromGlicko2Scale(muPrime, phiPrime);
  const finalRating = round2(Math.max(600, Math.min(3200, converted.rating)));
  const finalRd = round2(Math.max(30, Math.min(DEFAULT_RD, converted.rd)));
  const finalVolatility = round6(Math.max(0.02, Math.min(0.15, sigmaPrime)));

  return {
    rating: finalRating,
    rd: finalRd,
    volatility: finalVolatility,
    ratingDelta: round2(finalRating - player.rating),
    rdDelta: round2(finalRd - player.rd),
    expectedScore: round4(expectedSum / matches.length),
  };
}

/**
 * Predicts Team A win probability against Team B using aggregate team rating and combined RD.
 */
export function predictTeamWinProbability(
  teamA: Array<{ rating: number; rd: number }>,
  teamB: Array<{ rating: number; rd: number }>
): { winProbA: number; winProbB: number; avgA: number; avgB: number } {
  if (teamA.length === 0 || teamB.length === 0) {
    return { winProbA: 0.5, winProbB: 0.5, avgA: DEFAULT_RATING, avgB: DEFAULT_RATING };
  }

  const avgA = teamA.reduce((s, p) => s + p.rating, 0) / teamA.length;
  const avgB = teamB.reduce((s, p) => s + p.rating, 0) / teamB.length;

  const avgRdA = Math.sqrt(teamA.reduce((s, p) => s + p.rd * p.rd, 0) / teamA.length);
  const avgRdB = Math.sqrt(teamB.reduce((s, p) => s + p.rd * p.rd, 0) / teamB.length);
  const combinedPhi = Math.sqrt(avgRdA * avgRdA + avgRdB * avgRdB) / GLICKO2_SCALE;

  const muA = (avgA - DEFAULT_RATING) / GLICKO2_SCALE;
  const muB = (avgB - DEFAULT_RATING) / GLICKO2_SCALE;
  const winProbA = expectedOutcome(muA, muB, combinedPhi);

  return {
    winProbA: round4(winProbA),
    winProbB: round4(1 - winProbA),
    avgA: round2(avgA),
    avgB: round2(avgB),
  };
}

export function classifyMeritTier(
  rating: number
): 'SOVEREIGN' | 'APEX' | 'VANGUARD' | 'CONTENDER' | 'PROSPECT' {
  if (rating >= 1850) return 'SOVEREIGN';
  if (rating >= 1700) return 'APEX';
  if (rating >= 1550) return 'VANGUARD';
  if (rating >= 1400) return 'CONTENDER';
  return 'PROSPECT';
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function round6(n: number): number {
  return Math.round(n * 1000000) / 1000000;
}
