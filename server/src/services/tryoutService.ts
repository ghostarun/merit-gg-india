import type { RubricScores, TryoutPublicView, TryoutReviewRow, TryoutSubmissionRow } from '../types.js';

export const REQUIRED_BLIND_REVIEWS = 3;

export const RUBRIC_WEIGHTS = {
  mechanics: 0.25,
  positioning: 0.2,
  commsTiming: 0.2,
  ultEconomy: 0.15,
  adaptability: 0.2,
} as const;

export function computeWeightedMeritScore(scores: RubricScores): number {
  const weighted =
    scores.mechanics * RUBRIC_WEIGHTS.mechanics +
    scores.positioning * RUBRIC_WEIGHTS.positioning +
    scores.commsTiming * RUBRIC_WEIGHTS.commsTiming +
    scores.ultEconomy * RUBRIC_WEIGHTS.ultEconomy +
    scores.adaptability * RUBRIC_WEIGHTS.adaptability;
  return Math.round(weighted * 100) / 10; // 0 - 100 scale
}

export function classifyMeritOutcome(score: number): string {
  if (score >= 86) return 'S-Tier Roster Lock';
  if (score >= 76) return 'A-Tier Scrim Ready';
  if (score >= 65) return 'B-Tier Academy Prospect';
  return 'C-Tier Coaching Track';
}

/**
 * STRICT ANONYMIZER:
 * Until at least REQUIRED_BLIND_REVIEWS (3) independent rubric reviews lock in,
 * player handle, city, NRI flag, past org resumes, and Discord tag are COMPLETELY
 * STRIPPED from the returned view object — zero bias, zero politics, zero leakage.
 */
function sanitizeHttpVodUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return rawUrl.trim();
    }
    return '';
  } catch {
    return '';
  }
}

export function sanitizeTryoutForView(
  row: TryoutSubmissionRow,
  reviews: TryoutReviewRow[]
): TryoutPublicView {
  const reviewCount = reviews.length;
  const isRevealed = reviewCount >= REQUIRED_BLIND_REVIEWS;

  let rubricAverages: RubricScores | null = null;
  let meritScore: number | null = null;

  if (reviewCount > 0) {
    const sum = reviews.reduce(
      (acc, r) => ({
        mechanics: acc.mechanics + r.mechanics,
        positioning: acc.positioning + r.positioning,
        commsTiming: acc.commsTiming + r.commsTiming,
        ultEconomy: acc.ultEconomy + r.ultEconomy,
        adaptability: acc.adaptability + r.adaptability,
      }),
      { mechanics: 0, positioning: 0, commsTiming: 0, ultEconomy: 0, adaptability: 0 }
    );

    rubricAverages = {
      mechanics: round1(sum.mechanics / reviewCount),
      positioning: round1(sum.positioning / reviewCount),
      commsTiming: round1(sum.commsTiming / reviewCount),
      ultEconomy: round1(sum.ultEconomy / reviewCount),
      adaptability: round1(sum.adaptability / reviewCount),
    };

    meritScore = computeWeightedMeritScore(rubricAverages);
  }

  let heroPool: string[] = [];
  try {
    const parsed = JSON.parse(row.heroPoolJson);
    if (Array.isArray(parsed)) heroPool = parsed.map(String);
  } catch {
    heroPool = [];
  }

  return {
    id: row.id,
    candidateCode: row.candidateCode,
    game: row.game,
    role: row.role,
    heroPool,
    vodUrl: sanitizeHttpVodUrl(row.vodUrl),
    vodTitle: row.vodTitle,
    durationSec: row.durationSec,
    submittedAt: row.submittedAt,
    reviewCount,
    requiredReviews: REQUIRED_BLIND_REVIEWS,
    isRevealed,
    blindStatus: isRevealed ? 'MERIT_REVEALED' : 'BLIND_LOCKED',
    meritScore,
    meritTier: meritScore !== null ? classifyMeritOutcome(meritScore) : null,
    rubricAverages,
    reviews: reviews.map((r) => ({
      id: r.id,
      reviewerAlias: r.reviewerAlias,
      mechanics: r.mechanics,
      positioning: r.positioning,
      commsTiming: r.commsTiming,
      ultEconomy: r.ultEconomy,
      adaptability: r.adaptability,
      weightedScore: r.weightedScore,
      summary: r.summary,
      createdAt: r.createdAt,
    })),
    revealedIdentity: isRevealed
      ? {
          playerHandle: row.playerHandle,
          city: row.city,
          regionTag: row.regionTag,
          pastOrgs: row.pastOrgs,
          discordTag: row.discordTag,
          isNri: Boolean(row.isNri),
          revealedAt: row.revealedAt ?? new Date().toISOString(),
        }
      : null,
  };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
