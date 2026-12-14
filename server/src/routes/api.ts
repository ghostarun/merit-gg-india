import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import type { MeritDatabase } from '../db/database.js';
import type { GameTitle } from '../types.js';
import { solveBalancedPug } from '../services/pugSolver.js';
import { GAME_MAP_POOLS } from '../services/vetoEngine.js';
import { sseHub } from '../services/sseHub.js';
import { createExportRouter } from './export.js';
import { createDiscordRouter } from './discord.js';

const GameEnum = z.enum(['OW2', 'Valorant', 'Marvel Rivals']);
const RoleEnum = z.enum(['Tank', 'DPS', 'Support', 'Flex']);
const NoteCategoryEnum = z.enum(['Positioning', 'Ult Economy', 'Comms', 'Micro', 'Comp']);

const SAFE_HANDLE_RE = /^[A-Za-z0-9][A-Za-z0-9_.\- ]{1,31}$/;

const SafeHandleSchema = z
  .string()
  .trim()
  .min(2)
  .max(32)
  .regex(SAFE_HANDLE_RE, 'Handle must start with an alphanumeric character and use only letters, numbers, spaces, _, ., or -.');

const HttpUrlSchema = z
  .string()
  .trim()
  .url()
  .refine((raw) => {
    try {
      const parsed = new URL(raw);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
      return false;
    }
  }, 'vodUrl must use an http:// or https:// URL');

export interface ApiRouterOptions {
  reviewerTokens?: Record<string, string>;
  adminToken?: string;
}

function parseReviewerTokensEnv(): Record<string, string> {
  const raw = process.env.MERIT_REVIEWER_TOKENS?.trim();
  if (!raw) return {};
  if (raw.startsWith('{')) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'string' && k.trim() && v.trim()) {
          out[k.trim().toLowerCase()] = v.trim();
        }
      }
      return out;
    } catch {
      return {};
    }
  }
  const out: Record<string, string> = {};
  for (const pair of raw.split(',')) {
    const idx = pair.indexOf(':');
    if (idx > 0) {
      const alias = pair.slice(0, idx).trim().toLowerCase();
      const token = pair.slice(idx + 1).trim();
      if (alias && token) out[alias] = token;
    }
  }
  return out;
}

function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function parseGameQuery(raw: unknown): GameTitle | undefined {
  if (typeof raw !== 'string' || !raw) return undefined;
  const parsed = GameEnum.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}

export function createApiRouter(db: MeritDatabase, options?: ApiRouterOptions): Router {
  const router = Router();

  const normalizedReviewerTokens: Record<string, string> = {};
  const sourceReviewerTokens = options?.reviewerTokens ?? parseReviewerTokensEnv();
  for (const [alias, token] of Object.entries(sourceReviewerTokens)) {
    if (alias.trim() && token.trim()) {
      normalizedReviewerTokens[alias.trim().toLowerCase()] = token.trim();
    }
  }
  const reviewerAuthEnabled = Object.keys(normalizedReviewerTokens).length > 0;
  const configuredAdminToken = (options?.adminToken ?? process.env.MERIT_ADMIN_TOKEN ?? '').trim();

  function verifyAdminAuth(req: Request, res: Response): boolean {
    if (!configuredAdminToken) return true;
    const headerToken =
      typeof req.headers['x-merit-admin-token'] === 'string'
        ? req.headers['x-merit-admin-token'].trim()
        : typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer ')
        ? req.headers.authorization.slice(7).trim()
        : '';
    if (!headerToken || !constantTimeEqual(headerToken, configuredAdminToken)) {
      res.status(401).json({ error: 'Admin authorization token required for destructive action.', code: 'ADMIN_AUTH_REQUIRED' });
      return false;
    }
    return true;
  }

  router.get('/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'merit-gg-india',
      port: Number(process.env.PORT ?? 4248),
      sseClients: sseHub.clientCount,
      timestamp: new Date().toISOString(),
    });
  });

  router.get('/overview', (_req: Request, res: Response) => {
    res.json({
      ...db.getOverview(),
      mapPools: GAME_MAP_POOLS,
    });
  });

  // Live SSE Event Stream
  router.get('/events', (req: Request, res: Response) => {
    const clientId = crypto.randomUUID().slice(0, 8);
    sseHub.addClient(clientId, res);
    req.on('close', () => {
      sseHub.removeClient(clientId);
    });
  });

  // ---- Players & Glicko-2 Ladder ----

  router.get('/players', (_req: Request, res: Response) => {
    res.json({ players: db.listPlayers() });
  });

  router.post('/players', (req: Request, res: Response) => {
    const schema = z.object({
      handle: SafeHandleSchema,
      city: z.string().trim().min(2).max(40),
      regionTag: z.string().trim().min(2).max(20).optional(),
      primaryRole: RoleEnum,
      secondaryRole: RoleEnum.optional(),
      heroPool: z.array(z.string().trim().min(1).max(32)).min(1).max(8),
      isNri: z.boolean().optional(),
      pastOrgs: z.string().trim().max(100).optional(),
      discordTag: z.string().trim().max(40).optional(),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid player payload', details: parsed.error.flatten() });
      return;
    }

    try {
      const player = db.createPlayer(parsed.data);
      sseHub.broadcast('player:created', player);
      res.status(201).json({ player });
    } catch (err) {
      res.status(409).json({ error: (err as Error).message });
    }
  });

  router.get('/ladder', (req: Request, res: Response) => {
    const game = parseGameQuery(req.query.game) ?? 'OW2';
    res.json({
      game,
      entries: db.getLadder(game),
    });
  });

  // ---- Balanced PUG Matchmaker ----

  router.post('/pugs/solve', (req: Request, res: Response) => {
    const schema = z.object({
      game: GameEnum,
      playerIds: z.array(z.string().trim().min(1)).min(4).max(14),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid PUG solve request', details: parsed.error.flatten() });
      return;
    }

    const uniqueIds = Array.from(new Set(parsed.data.playerIds));
    if (uniqueIds.length !== parsed.data.playerIds.length) {
      res.status(400).json({ error: 'Duplicate player IDs are not allowed in PUG lobby selection.' });
      return;
    }
    if (uniqueIds.length % 2 !== 0 || uniqueIds.length < 4) {
      res.status(400).json({ error: 'Select an even number of unique players (4 to 14, recommended 10 or 12).' });
      return;
    }

    const ladder = db.getLadder(parsed.data.game);
    const byId = new Map(ladder.map((e) => [e.playerId, e]));
    const candidates = uniqueIds
      .map((id) => byId.get(id))
      .filter((e): e is NonNullable<typeof e> => Boolean(e))
      .map((e) => ({
        playerId: e.playerId,
        handle: e.handle,
        city: e.city,
        primaryRole: e.primaryRole,
        secondaryRole: e.secondaryRole,
        heroPool: e.heroPool,
        rating: e.rating,
        rd: e.rd,
        volatility: e.volatility,
      }));

    if (candidates.length !== uniqueIds.length) {
      res.status(404).json({ error: 'One or more player IDs were not found in the Merit Ladder.' });
      return;
    }

    try {
      const result = solveBalancedPug(candidates, parsed.data.game);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.post('/pugs/commit', (req: Request, res: Response) => {
    const schema = z.object({
      game: GameEnum,
      mapName: z.string().trim().min(2).max(60),
      teamAIds: z.array(z.string().trim().min(1)).min(2).max(7),
      teamBIds: z.array(z.string().trim().min(1)).min(2).max(7),
      winner: z.enum(['A', 'B']),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid PUG result payload', details: parsed.error.flatten() });
      return;
    }

    const { teamAIds, teamBIds } = parsed.data;
    if (teamAIds.length !== teamBIds.length) {
      res.status(400).json({ error: 'Team A and Team B must have the same number of players.' });
      return;
    }
    const setA = new Set(teamAIds);
    const setB = new Set(teamBIds);
    if (setA.size !== teamAIds.length || setB.size !== teamBIds.length) {
      res.status(400).json({ error: 'Duplicate player IDs are not allowed within Team A or Team B.' });
      return;
    }
    const combined = new Set([...teamAIds, ...teamBIds]);
    if (combined.size !== teamAIds.length + teamBIds.length) {
      res.status(400).json({ error: 'Team A and Team B must be disjoint — no player can appear on both teams.' });
      return;
    }

    try {
      const match = db.recordPugMatch(parsed.data);
      const updatedLadder = db.getLadder(parsed.data.game);
      sseHub.broadcast('pug:completed', { match, game: parsed.data.game });
      res.status(201).json({ match, ladder: updatedLadder });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.get('/pugs/history', (req: Request, res: Response) => {
    const game = parseGameQuery(req.query.game);
    res.json({ history: db.listPugHistory(game) });
  });

  // ---- Blind Merit Tryout Engine ----

  router.get('/tryouts', (req: Request, res: Response) => {
    const game = parseGameQuery(req.query.game);
    res.json({ tryouts: db.listTryouts(game) });
  });

  router.get('/tryouts/:id', (req: Request, res: Response) => {
    const tryout = db.getTryoutById(String(req.params.id));
    if (!tryout) {
      res.status(404).json({ error: 'Tryout candidate not found.' });
      return;
    }
    res.json({ tryout });
  });

  router.post('/tryouts', (req: Request, res: Response) => {
    const schema = z.object({
      playerHandle: SafeHandleSchema,
      city: z.string().trim().min(2).max(40),
      regionTag: z.string().trim().max(24).optional(),
      isNri: z.boolean().optional(),
      pastOrgs: z.string().trim().max(120).optional(),
      discordTag: z.string().trim().max(40).optional(),
      game: GameEnum,
      role: RoleEnum,
      heroPool: z.array(z.string().trim().min(1).max(32)).min(1).max(6),
      vodUrl: HttpUrlSchema,
      vodTitle: z.string().trim().min(3).max(120),
      durationSec: z.number().int().min(30).max(7200).optional(),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid tryout submission', details: parsed.error.flatten() });
      return;
    }

    try {
      const tryout = db.createTryout(parsed.data);
      sseHub.broadcast('tryout:submitted', { id: tryout.id, candidateCode: tryout.candidateCode, game: tryout.game });
      res.status(201).json({ tryout });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.post('/tryouts/:id/reviews', (req: Request, res: Response) => {
    const schema = z.object({
      reviewerAlias: z.string().trim().min(2).max(32),
      reviewerToken: z.string().trim().min(1).max(128).optional(),
      mechanics: z.number().min(1).max(10),
      positioning: z.number().min(1).max(10),
      commsTiming: z.number().min(1).max(10),
      ultEconomy: z.number().min(1).max(10),
      adaptability: z.number().min(1).max(10),
      summary: z.string().trim().min(5).max(400),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid rubric review', details: parsed.error.flatten() });
      return;
    }

    if (reviewerAuthEnabled) {
      const normalizedAlias = parsed.data.reviewerAlias.replace(/\s+/g, ' ').toLowerCase();
      const expectedToken = normalizedReviewerTokens[normalizedAlias];
      const suppliedToken =
        (typeof req.headers['x-reviewer-token'] === 'string' ? req.headers['x-reviewer-token'].trim() : '') ||
        parsed.data.reviewerToken ||
        '';
      if (!expectedToken || !suppliedToken || !constantTimeEqual(suppliedToken, expectedToken)) {
        res.status(401).json({
          error: 'Valid pre-provisioned reviewer token required to submit blind tryout evaluations.',
          code: 'REVIEWER_AUTH_REQUIRED',
        });
        return;
      }
    }

    try {
      const result = db.addTryoutReview(String(req.params.id), {
        reviewerAlias: parsed.data.reviewerAlias,
        scores: {
          mechanics: parsed.data.mechanics,
          positioning: parsed.data.positioning,
          commsTiming: parsed.data.commsTiming,
          ultEconomy: parsed.data.ultEconomy,
          adaptability: parsed.data.adaptability,
        },
        summary: parsed.data.summary,
      });

      sseHub.broadcast(result.justUnlocked ? 'tryout:revealed' : 'tryout:reviewed', {
        id: result.tryout.id,
        candidateCode: result.tryout.candidateCode,
        reviewCount: result.tryout.reviewCount,
        isRevealed: result.tryout.isRevealed,
        meritScore: result.tryout.meritScore,
      });

      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // ---- Weekend Cup Tournaments ----

  router.get('/tournaments', (req: Request, res: Response) => {
    const game = parseGameQuery(req.query.game);
    res.json({ tournaments: db.listTournaments(game) });
  });

  router.post('/tournaments', (req: Request, res: Response) => {
    const schema = z.object({
      name: z.string().trim().min(3).max(100),
      game: GameEnum,
      format: z.enum(['SINGLE_ELIM', 'DOUBLE_ELIM']),
      teamNames: z.array(z.string().trim().min(2).max(40)).length(8).optional(),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid tournament creation payload', details: parsed.error.flatten() });
      return;
    }

    const tournament = db.createTournament(parsed.data);
    sseHub.broadcast('tournament:created', { id: tournament.id, name: tournament.name, game: tournament.game });
    res.status(201).json({ tournament });
  });

  router.post('/tournaments/:id/matches/:matchId/report', (req: Request, res: Response) => {
    const schema = z.object({
      scoreA: z.number().int().min(0).max(5),
      scoreB: z.number().int().min(0).max(5),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid score payload', details: parsed.error.flatten() });
      return;
    }

    try {
      const out = db.reportTournamentMatch(
        String(req.params.id),
        String(req.params.matchId),
        parsed.data.scoreA,
        parsed.data.scoreB
      );
      sseHub.broadcast('tournament:updated', {
        tournamentId: out.tournament.id,
        matchId: String(req.params.matchId),
        status: out.tournament.status,
      });
      res.json(out);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // ---- Live Map-Veto Room ----

  router.get('/vetos', (req: Request, res: Response) => {
    const game = parseGameQuery(req.query.game);
    res.json({ vetos: db.listVetoRooms(game), mapPools: GAME_MAP_POOLS });
  });

  router.post('/vetos', (req: Request, res: Response) => {
    const schema = z.object({
      title: z.string().trim().min(3).max(100),
      game: GameEnum,
      format: z.enum(['BO1', 'BO3']),
      teamA: z.string().trim().min(2).max(50),
      teamB: z.string().trim().min(2).max(50),
      turnDurationSec: z.number().int().min(15).max(180).optional(),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid veto room payload', details: parsed.error.flatten() });
      return;
    }

    const room = db.createVeto(parsed.data);
    sseHub.broadcast('veto:created', room);
    res.status(201).json({ veto: room });
  });

  router.post('/vetos/:id/action', (req: Request, res: Response) => {
    const schema = z.object({
      team: z.enum(['A', 'B']),
      mapName: z.string().trim().min(2).max(80),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid veto action payload', details: parsed.error.flatten() });
      return;
    }

    try {
      const room = db.performVetoAction(String(req.params.id), parsed.data.team, parsed.data.mapName);
      sseHub.broadcast('veto:updated', room);
      res.json({ veto: room });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // ---- Timestamped VOD Coaching Notes ----

  router.get('/notes', (req: Request, res: Response) => {
    const tryoutId = typeof req.query.tryoutId === 'string' && req.query.tryoutId ? req.query.tryoutId : undefined;
    res.json({ notes: db.listNotes(tryoutId) });
  });

  router.post('/notes', (req: Request, res: Response) => {
    const schema = z.object({
      tryoutId: z.string().trim().nullable().optional(),
      game: GameEnum,
      mapName: z.string().trim().min(2).max(60),
      timestampSec: z.number().int().min(0).max(14400),
      category: NoteCategoryEnum,
      author: z.string().trim().min(2).max(40),
      note: z.string().trim().min(3).max(500),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid coaching note payload', details: parsed.error.flatten() });
      return;
    }

    const created = db.addNote(parsed.data);
    sseHub.broadcast('note:added', created);
    res.status(201).json({ note: created });
  });

  router.delete('/notes/:id', (req: Request, res: Response) => {
    if (!verifyAdminAuth(req, res)) return;
    const deleted = db.deleteNote(String(req.params.id));
    if (!deleted) {
      res.status(404).json({ error: 'Note not found.' });
      return;
    }
    sseHub.broadcast('note:deleted', { id: String(req.params.id) });
    res.json({ ok: true });
  });

  // ---- Coach Scrim Scorecards ----

  router.get('/scrims', (req: Request, res: Response) => {
    const rawGame = req.query.game;
    if (typeof rawGame === 'string' && rawGame.length > 0 && !GameEnum.safeParse(rawGame).success) {
      res.status(400).json({ error: 'Invalid game parameter. Use OW2, Valorant, or Marvel Rivals.' });
      return;
    }
    const game = parseGameQuery(rawGame);
    res.json({
      scrims: db.listScrimLogs(game),
      summary: db.getScrimSummary(game),
    });
  });

  router.post('/scrims', (req: Request, res: Response) => {
    const schema = z
      .object({
        game: GameEnum,
        opponent: z.string().trim().min(2).max(60),
        mapName: z.string().trim().min(2).max(60),
        scoreUs: z.number().int().min(0).max(30),
        scoreThem: z.number().int().min(0).max(30),
        mvp: z.string().trim().min(2).max(40),
        keyMistake: z.string().trim().min(3).max(400),
        nextScrimDrill: z.string().trim().min(3).max(400),
        coachAuthor: z.string().trim().min(2).max(40).optional(),
      })
      .superRefine((data, ctx) => {
        if (!GAME_MAP_POOLS[data.game].includes(data.mapName)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['mapName'],
            message: `Invalid map "${data.mapName}" for ${data.game}. Allowed: ${GAME_MAP_POOLS[data.game].join(', ')}.`,
          });
        }
        if (data.scoreUs === 0 && data.scoreThem === 0) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['scoreUs'],
            message: 'Empty 0-0 scrim scorecards are not allowed.',
          });
        }
        if (data.scoreUs === 30 && data.scoreThem === 30) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['scoreUs'],
            message: 'Invalid 30-30 tie scrim score.',
          });
        }
      });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid scrim scorecard payload', details: parsed.error.flatten() });
      return;
    }

    try {
      const scrim = db.addScrimLog(parsed.data);
      sseHub.broadcast('scrim:logged', scrim);
      res.status(201).json({ scrim });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  router.delete('/scrims/:id', (req: Request, res: Response) => {
    if (!verifyAdminAuth(req, res)) return;
    const deleted = db.deleteScrimLog(String(req.params.id));
    if (!deleted) {
      res.status(404).json({ error: 'Scrim scorecard not found.' });
      return;
    }
    sseHub.broadcast('scrim:deleted', { id: String(req.params.id) });
    res.json({ ok: true });
  });

  router.use('/export', createExportRouter(db));
  router.use('/discord', createDiscordRouter(db));

  return router;
}
