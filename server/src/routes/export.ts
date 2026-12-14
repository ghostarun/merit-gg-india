import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import type { MeritDatabase } from '../db/database.js';
import type { GameTitle, TryoutPublicView } from '../types.js';

const GameEnum = z.enum(['OW2', 'Valorant', 'Marvel Rivals']);

function parseGameQuery(raw: unknown): GameTitle | undefined {
  if (typeof raw !== 'string' || !raw) return undefined;
  const parsed = GameEnum.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}

export function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }
  if (typeof value === 'boolean') {
    return String(value);
  }
  let str = String(value);
  // MG-01: Neutralize CSV formula injection (=, +, -, @, |, \t, \r after optional leading whitespace)
  // before RFC-4180 quoting, while keeping genuine numeric columns numeric & intact.
  if (/^[\t\r\n ]*[=+\-@|\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function gameSlug(game: GameTitle): string {
  return game.toLowerCase().replace(/[^a-z0-9]+/g, '-');
}

/**
 * Defense-in-depth guard for blind tryout exports:
 * Guarantees locked candidates NEVER leak revealedIdentity or any unrevealed metadata.
 */
function enforceStrictBlindExport(tryout: TryoutPublicView): TryoutPublicView {
  const isRevealed = Boolean(tryout.isRevealed && tryout.reviewCount >= tryout.requiredReviews);
  return {
    id: tryout.id,
    candidateCode: tryout.candidateCode,
    game: tryout.game,
    role: tryout.role,
    heroPool: [...tryout.heroPool],
    vodUrl: tryout.vodUrl,
    vodTitle: tryout.vodTitle,
    durationSec: tryout.durationSec,
    submittedAt: tryout.submittedAt,
    reviewCount: tryout.reviewCount,
    requiredReviews: tryout.requiredReviews,
    isRevealed,
    blindStatus: isRevealed ? 'MERIT_REVEALED' : 'BLIND_LOCKED',
    meritScore: tryout.meritScore,
    meritTier: tryout.meritTier,
    rubricAverages: tryout.rubricAverages ? { ...tryout.rubricAverages } : null,
    reviews: tryout.reviews.map((r) => ({ ...r })),
    revealedIdentity: isRevealed && tryout.revealedIdentity ? { ...tryout.revealedIdentity } : null,
  };
}

export function createExportRouter(db: MeritDatabase): Router {
  const router = Router();

  // GET /api/export/ladder.csv?game=OW2
  router.get('/ladder.csv', (req: Request, res: Response) => {
    const rawGame = req.query.game;
    if (typeof rawGame === 'string' && rawGame.length > 0 && !GameEnum.safeParse(rawGame).success) {
      res.status(400).json({ error: 'Invalid game parameter. Use OW2, Valorant, or Marvel Rivals.' });
      return;
    }

    const game = parseGameQuery(rawGame) ?? 'OW2';
    const entries = db.getLadder(game);

    const headers = [
      'meritRank',
      'handle',
      'city',
      'game',
      'primaryRole',
      'secondaryRole',
      'rating',
      'rd',
      'volatility',
      'wins',
      'losses',
      'winRate',
      'streak',
      'tier',
      'heroPool',
    ];

    const lines = [
      headers.join(','),
      ...entries.map((entry) =>
        [
          entry.meritRank,
          entry.handle,
          entry.city,
          entry.game,
          entry.primaryRole,
          entry.secondaryRole,
          Math.round(entry.rating * 100) / 100,
          Math.round(entry.rd * 100) / 100,
          entry.volatility,
          entry.wins,
          entry.losses,
          entry.winRate,
          entry.streak,
          entry.tier,
          entry.heroPool.join(' | '),
        ]
          .map(escapeCsvCell)
          .join(',')
      ),
    ];

    const csvBody = lines.join('\r\n') + '\r\n';
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="merit-gg-ladder-${gameSlug(game)}.csv"`);
    res.send(csvBody);
  });

  // GET /api/export/tryouts.json (optional ?game=OW2)
  // Strictly enforces blind anonymization — NEVER leaks handles/cities/orgs of locked candidates.
  router.get('/tryouts.json', (req: Request, res: Response) => {
    const rawGame = req.query.game;
    if (typeof rawGame === 'string' && rawGame.length > 0 && !GameEnum.safeParse(rawGame).success) {
      res.status(400).json({ error: 'Invalid game parameter. Use OW2, Valorant, or Marvel Rivals.' });
      return;
    }

    const game = parseGameQuery(rawGame);
    const tryouts = db.listTryouts(game).map(enforceStrictBlindExport);
    const blindLockedCount = tryouts.filter((t) => !t.isRevealed).length;
    const revealedCount = tryouts.length - blindLockedCount;

    const payload = {
      service: 'merit-gg-india',
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      strictBlindAnonymization: true,
      gameFilter: game ?? 'ALL',
      totalCandidates: tryouts.length,
      blindLockedCount,
      revealedCount,
      tryouts,
    };

    const suffix = game ? `-${gameSlug(game)}` : '-all';
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="merit-gg-tryouts${suffix}.json"`);
    res.send(JSON.stringify(payload, null, 2));
  });

  // GET /api/export/tournaments.json (optional ?game=OW2)
  router.get('/tournaments.json', (req: Request, res: Response) => {
    const rawGame = req.query.game;
    if (typeof rawGame === 'string' && rawGame.length > 0 && !GameEnum.safeParse(rawGame).success) {
      res.status(400).json({ error: 'Invalid game parameter. Use OW2, Valorant, or Marvel Rivals.' });
      return;
    }

    const game = parseGameQuery(rawGame);
    const tournaments = db.listTournaments(game);
    const payload = {
      service: 'merit-gg-india',
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      gameFilter: game ?? 'ALL',
      totalTournaments: tournaments.length,
      tournaments,
    };

    const suffix = game ? `-${gameSlug(game)}` : '-all';
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="merit-gg-tournaments${suffix}.json"`);
    res.send(JSON.stringify(payload, null, 2));
  });

  return router;
}
