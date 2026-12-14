import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import type { MeritDatabase } from '../db/database.js';
import type { DiscordEmbed, DiscordWebhookPayload, GameTitle } from '../types.js';
import { solveBalancedPug } from '../services/pugSolver.js';
import { sseHub } from '../services/sseHub.js';

const GameEnum = z.enum(['OW2', 'Valorant', 'Marvel Rivals']);
const EmbedTypeEnum = z.enum(['balanced_pug', 'ladder_top5', 'tryout_reveal']);

const EmbedRequestSchema = z.object({
  type: EmbedTypeEnum,
  game: GameEnum.optional(),
  playerIds: z.array(z.string().trim().min(1)).min(4).max(14).optional(),
  mapName: z.string().trim().min(2).max(60).optional(),
  tryoutId: z.string().trim().min(1).max(40).optional(),
  candidateCode: z.string().trim().min(1).max(40).optional(),
});

const AnnounceRequestSchema = EmbedRequestSchema.extend({
  webhookUrl: z.string().trim().url().optional(),
  dryRun: z.boolean().optional(),
});

type BuildEmbedSuccess = {
  ok: true;
  type: z.infer<typeof EmbedTypeEnum>;
  payload: DiscordWebhookPayload;
  markdown: string;
  meta: Record<string, unknown>;
};

type BuildEmbedError = {
  ok: false;
  status: number;
  error: string;
  code?: string;
  details?: Record<string, unknown>;
};

type BuildEmbedResult = BuildEmbedSuccess | BuildEmbedError;

const DISCORD_COLORS = {
  balanced_pug: 0x06b6d4, // Cyan broadcast
  ladder_top5: 0xf59e0b, // Merit gold
  tryout_reveal: 0x10b981, // Emerald verified merit
} as const;

const DISCORD_WEBHOOK_HOSTS = new Set([
  'discord.com',
  'discordapp.com',
  'ptb.discord.com',
  'canary.discord.com',
]);

const DISCORD_WEBHOOK_PATH_RE = /^\/api(?:\/v\d{1,2})?\/webhooks\/\d{15,22}\/[A-Za-z0-9_-]{30,120}\/?$/;
const DISCORD_SNOWFLAKE_RE = /^\d{15,22}$/;
const DISCORD_FETCH_TIMEOUT_MS = 5000;
const DISCORD_RATE_WINDOW_MS = 60_000;
const DISCORD_RATE_MAX_LIVE_PER_MIN = 10;

function clampEmbedText(value: string, maxLen: number, fallback = '—'): string {
  const text = value.trim();
  if (!text) return fallback;
  if (text.length <= maxLen) return text;
  return `${text.slice(0, Math.max(1, maxLen - 1))}…`;
}

export function isAllowedDiscordWebhookUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password || parsed.port || parsed.hash) return false;
    if (!DISCORD_WEBHOOK_HOSTS.has(parsed.hostname.toLowerCase())) return false;
    if (!DISCORD_WEBHOOK_PATH_RE.test(parsed.pathname)) return false;

    for (const [key, value] of parsed.searchParams.entries()) {
      if (key === 'wait') {
        if (value !== 'true' && value !== 'false') return false;
      } else if (key === 'thread_id') {
        if (!DISCORD_SNOWFLAKE_RE.test(value)) return false;
      } else {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

async function readBoundedText(res: globalThis.Response, maxBytes = 1024): Promise<string> {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let output = '';
  try {
    while (total < maxBytes) {
      const { value, done } = await reader.read();
      if (done || !value) break;
      const remaining = maxBytes - total;
      const slice = value.byteLength > remaining ? value.subarray(0, remaining) : value;
      output += decoder.decode(slice, { stream: true });
      total += slice.byteLength;
      if (total >= maxBytes) {
        await reader.cancel().catch(() => {});
        break;
      }
    }
    output += decoder.decode();
  } catch {
    // ignore read abort
  }
  return output;
}

function buildDiscordEmbed(
  db: MeritDatabase,
  input: z.infer<typeof EmbedRequestSchema>
): BuildEmbedResult {
  const nowIso = new Date().toISOString();

  if (input.type === 'ladder_top5') {
    const game: GameTitle = input.game ?? 'OW2';
    const top5 = db.getLadder(game).slice(0, 5);
    if (top5.length === 0) {
      return { ok: false, status: 404, error: `No ladder entries found for ${game}.` };
    }

    const medals = ['🥇', '🥈', '🥉', '4️⃣', '5️⃣'];
    const lines = top5.map(
      (e, idx) =>
        `${medals[idx]} **#${e.meritRank} ${e.handle}** — \`${Math.round(e.rating)} ±${Math.round(e.rd)}\` (${e.tier}) · ${e.primaryRole} · ${e.city} · ${e.winRate}% WR`
    );

    const embed: DiscordEmbed = {
      author: { name: 'MERIT.GG INDIA · GLICKO-2 LADDER ENGINE' },
      title: clampEmbedText(`🏆 ${game} Top 5 Merit Leaderboard`, 256),
      description: clampEmbedText(
        `Live verified Indian standings computed with Glicko-2 uncertainty (RD) & volatility.\n\n${lines.join('\n')}`,
        4096
      ),
      color: DISCORD_COLORS.ladder_top5,
      fields: [
        {
          name: '👑 #1 Merit Leader',
          value: clampEmbedText(`**${top5[0].handle}** (${Math.round(top5[0].rating)} SR · ${top5[0].city})`, 1024),
          inline: true,
        },
        {
          name: '📊 Active Pool',
          value: `${db.getLadder(game).length} Ranked Players`,
          inline: true,
        },
        {
          name: '🛡️ Integrity',
          value: 'Zero-Politics Glicko-2',
          inline: true,
        },
      ],
      footer: { text: `MERIT.GG INDIA v4 · ${game} Merit Standings` },
      timestamp: nowIso,
    };

    const payload: DiscordWebhookPayload = {
      username: 'MERIT.GG INDIA',
      content: clampEmbedText(`📊 **Live ${game} Merit Ladder Update — Top 5 Standings**`, 2000),
      allowed_mentions: { parse: [] },
      embeds: [embed],
    };

    const markdown = [
      `## 🏆 MERIT.GG INDIA — ${game} Top 5 Glicko-2 Merit Ladder`,
      ...lines,
      '',
      `> Verified Zero-Politics Glicko-2 Standings · ${top5[0].handle} leads at ${Math.round(top5[0].rating)} SR`,
    ].join('\n');

    return {
      ok: true,
      type: 'ladder_top5',
      payload,
      markdown,
      meta: { game, count: top5.length, leader: top5[0].handle },
    };
  }

  if (input.type === 'balanced_pug') {
    const game: GameTitle = input.game ?? 'OW2';
    const ladder = db.getLadder(game);
    const defaultSize = game === 'Marvel Rivals' ? 12 : 10;

    let selectedIds: string[];
    if (input.playerIds && input.playerIds.length >= 4) {
      selectedIds = Array.from(new Set(input.playerIds));
      if (selectedIds.length % 2 !== 0) {
        return {
          ok: false,
          status: 400,
          error: 'Balanced PUG requires an even number of unique player IDs.',
        };
      }
    } else {
      selectedIds = ladder.slice(0, defaultSize).map((e) => e.playerId);
    }

    const byId = new Map(ladder.map((e) => [e.playerId, e]));
    const candidates = selectedIds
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

    if (candidates.length < 4 || candidates.length % 2 !== 0) {
      return {
        ok: false,
        status: 400,
        error: 'Not enough valid players found to solve a balanced PUG.',
      };
    }

    const solved = solveBalancedPug(candidates, game);
    const split = solved.bestSplit;
    const winA = (split.winProbA * 100).toFixed(1);
    const winB = (split.winProbB * 100).toFixed(1);
    const mapLabel =
      input.mapName?.trim() ||
      (game === 'OW2' ? 'Ilios' : game === 'Valorant' ? 'Ascent' : 'Tokyo 2099: Shin-Shibuya');

    const formatRoster = (team: typeof split.teamA) =>
      clampEmbedText(
        team
          .map((p) => `• **${p.handle}** \`[${p.primaryRole}]\` — ${Math.round(p.rating)} SR`)
          .join('\n'),
        1024
      );

    const embed: DiscordEmbed = {
      author: { name: 'MERIT.GG INDIA · BALANCED PUG SOLVER' },
      title: clampEmbedText(`⚖️ ${game} ${solved.teamSize}v${solved.teamSize} Balanced PUG Lobby Ready`, 256),
      description: clampEmbedText(
        `Optimal split selected from **${solved.evaluatedSplits}** combinations on **${mapLabel}**.\nFairness Index: **${split.fairnessIndex}%** · Rating Delta: **Δ ${split.ratingDelta} SR**`,
        4096
      ),
      color: DISCORD_COLORS.balanced_pug,
      fields: [
        {
          name: clampEmbedText(`🔵 Team A (Avg ${Math.round(split.avgRatingA)} SR · ${winA}% Win Prob)`, 256),
          value: formatRoster(split.teamA),
          inline: true,
        },
        {
          name: clampEmbedText(`🔴 Team B (Avg ${Math.round(split.avgRatingB)} SR · ${winB}% Win Prob)`, 256),
          value: formatRoster(split.teamB),
          inline: true,
        },
        {
          name: '🎯 Match Win Probability',
          value: clampEmbedText(`Team A **${winA}%** vs Team B **${winB}%** | Map: **${mapLabel}**`, 1024),
          inline: false,
        },
      ],
      footer: { text: `MERIT.GG INDIA v4 · Glicko-2 Optimal Matchmaker` },
      timestamp: nowIso,
    };

    const payload: DiscordWebhookPayload = {
      username: 'MERIT.GG INDIA',
      content: clampEmbedText(`⚔️ **Balanced ${solved.teamSize}v${solved.teamSize} ${game} PUG Popped on ${mapLabel}!**`, 2000),
      allowed_mentions: { parse: [] },
      embeds: [embed],
    };

    const markdown = [
      `## ⚖️ MERIT.GG INDIA — ${game} ${solved.teamSize}v${solved.teamSize} Balanced PUG (${mapLabel})`,
      `**Fairness Index:** ${split.fairnessIndex}% | **Rating Delta:** Δ ${split.ratingDelta} SR | **Win Prob:** Team A ${winA}% vs Team B ${winB}%`,
      '',
      `### 🔵 Team A (Avg ${Math.round(split.avgRatingA)} SR)`,
      ...split.teamA.map((p) => `- **${p.handle}** [${p.primaryRole}] (${Math.round(p.rating)} SR)`),
      '',
      `### 🔴 Team B (Avg ${Math.round(split.avgRatingB)} SR)`,
      ...split.teamB.map((p) => `- **${p.handle}** [${p.primaryRole}] (${Math.round(p.rating)} SR)`),
    ].join('\n');

    return {
      ok: true,
      type: 'balanced_pug',
      payload,
      markdown,
      meta: {
        game,
        mapName: mapLabel,
        teamSize: solved.teamSize,
        fairnessIndex: split.fairnessIndex,
        winProbA: split.winProbA,
        winProbB: split.winProbB,
      },
    };
  }

  // ---- tryout_reveal (STRICT BLIND ANONYMIZATION GUARD!) ----
  const identifier = input.tryoutId?.trim() || input.candidateCode?.trim();
  if (!identifier) {
    return {
      ok: false,
      status: 400,
      error: 'Provide tryoutId or candidateCode for tryout_reveal announcements.',
    };
  }

  const tryout = db.getTryoutByIdOrCode(identifier);
  if (!tryout) {
    return {
      ok: false,
      status: 404,
      error: `Tryout candidate "${identifier}" not found.`,
    };
  }

  // STRICT SECURITY INVARIANT: Refuse locked blind candidates with HTTP 403 — ZERO identity leak!
  if (
    !tryout.isRevealed ||
    tryout.blindStatus !== 'MERIT_REVEALED' ||
    tryout.reviewCount < tryout.requiredReviews ||
    !tryout.revealedIdentity
  ) {
    return {
      ok: false,
      status: 403,
      code: 'BLIND_LOCKED',
      error: `Blind anonymization lock active: candidate ${tryout.candidateCode} has ${tryout.reviewCount}/${tryout.requiredReviews} reviews and cannot be announced until 3 independent blind reviews complete.`,
      details: {
        candidateCode: tryout.candidateCode,
        blindStatus: 'BLIND_LOCKED',
        reviewCount: tryout.reviewCount,
        requiredReviews: tryout.requiredReviews,
      },
    };
  }

  const idInfo = tryout.revealedIdentity;
  const rubric = tryout.rubricAverages;
  const rubricSummary = rubric
    ? `Mechanics **${rubric.mechanics}** · Positioning **${rubric.positioning}** · Comms **${rubric.commsTiming}** · Ult Econ **${rubric.ultEconomy}** · Adaptability **${rubric.adaptability}**`
    : 'Rubric averages finalized.';

  const embed: DiscordEmbed = {
    author: { name: 'MERIT.GG INDIA · BLIND TRYOUT REVEAL' },
    title: clampEmbedText(`🔓 Merit Reveal Unlocked — #${tryout.candidateCode} → ${idInfo.playerHandle}`, 256),
    description: clampEmbedText(
      `All **${tryout.reviewCount}** independent blind reviews have locked with zero identity bias. Identity vault unlocked on verified gameplay merit.`,
      4096
    ),
    color: DISCORD_COLORS.tryout_reveal,
    fields: [
      {
        name: '🎮 Candidate Identity',
        value: clampEmbedText(`**${idInfo.playerHandle}**\n${idInfo.city} (${idInfo.regionTag})`, 1024),
        inline: true,
      },
      {
        name: '🏅 Final Merit Score',
        value: clampEmbedText(`**${tryout.meritScore ?? 0} / 100**\n${tryout.meritTier ?? 'Verified'}`, 1024),
        inline: true,
      },
      {
        name: '🛡️ Role & Pool',
        value: clampEmbedText(`${tryout.game} · **${tryout.role}**\n${tryout.heroPool.join(', ')}`, 1024),
        inline: true,
      },
      {
        name: '📐 5-Axis Blind Rubric Breakdown',
        value: clampEmbedText(rubricSummary, 1024),
        inline: false,
      },
      {
        name: '📋 Background (Unlocked Post-Review)',
        value: clampEmbedText(`Past Orgs: ${idInfo.pastOrgs} · Discord: \`${idInfo.discordTag || 'N/A'}\``, 1024),
        inline: false,
      },
    ],
    footer: { text: `MERIT.GG INDIA v4 · 100% Zero-Politics Blind Review Verified` },
    timestamp: nowIso,
  };

  const payload: DiscordWebhookPayload = {
    username: 'MERIT.GG INDIA',
    content: clampEmbedText(
      `🔓 **Blind Tryout #${tryout.candidateCode} Merit Reveal Unlocked: ${idInfo.playerHandle} (${tryout.meritScore}/100)!**`,
      2000
    ),
    allowed_mentions: { parse: [] },
    embeds: [embed],
  };

  const markdown = [
    `## 🔓 MERIT.GG INDIA — Blind Tryout Reveal (#${tryout.candidateCode})`,
    `**Player:** ${idInfo.playerHandle} (${idInfo.city} · ${idInfo.regionTag})`,
    `**Game & Role:** ${tryout.game} · ${tryout.role} (${tryout.heroPool.join(', ')})`,
    `**Final Merit Score:** ${tryout.meritScore}/100 — **${tryout.meritTier}** (${tryout.reviewCount}/${tryout.requiredReviews} blind reviews locked)`,
    `**Rubric:** ${rubricSummary}`,
  ].join('\n');

  return {
    ok: true,
    type: 'tryout_reveal',
    payload,
    markdown,
    meta: {
      tryoutId: tryout.id,
      candidateCode: tryout.candidateCode,
      meritScore: tryout.meritScore,
      playerHandle: idInfo.playerHandle,
    },
  };
}

export function createDiscordRouter(db: MeritDatabase): Router {
  const router = Router();
  const liveDispatchLog = new Map<string, number[]>();

  function checkRateLimit(clientKey: string): boolean {
    const now = Date.now();
    const recent = (liveDispatchLog.get(clientKey) ?? []).filter((ts) => now - ts < DISCORD_RATE_WINDOW_MS);
    if (recent.length >= DISCORD_RATE_MAX_LIVE_PER_MIN) {
      liveDispatchLog.set(clientKey, recent);
      return false;
    }
    recent.push(now);
    liveDispatchLog.set(clientKey, recent);
    return true;
  }

  // POST /api/discord/embed-preview
  router.post('/embed-preview', (req: Request, res: Response) => {
    const parsed = EmbedRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid Discord embed request payload.', details: parsed.error.flatten() });
      return;
    }

    const built = buildDiscordEmbed(db, parsed.data);
    if (!built.ok) {
      res.status(built.status).json({
        error: built.error,
        ...(built.code ? { code: built.code } : {}),
        ...(built.details ? { details: built.details } : {}),
      });
      return;
    }

    res.json({
      ok: true,
      type: built.type,
      payload: built.payload,
      markdown: built.markdown,
      meta: built.meta,
    });
  });

  // POST /api/discord/announce
  router.post('/announce', async (req: Request, res: Response) => {
    const parsed = AnnounceRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid Discord announce payload.', details: parsed.error.flatten() });
      return;
    }

    // Build and enforce strict blind guard BEFORE checking or calling any external webhook!
    const built = buildDiscordEmbed(db, parsed.data);
    if (!built.ok) {
      res.status(built.status).json({
        error: built.error,
        ...(built.code ? { code: built.code } : {}),
        ...(built.details ? { details: built.details } : {}),
      });
      return;
    }

    if (parsed.data.dryRun || !parsed.data.webhookUrl) {
      if (!parsed.data.dryRun && !parsed.data.webhookUrl) {
        res.status(400).json({
          error: 'Provide a valid Discord webhookUrl (https://discord.com/api/webhooks/...) or set dryRun: true.',
        });
        return;
      }
      res.json({
        ok: true,
        delivered: false,
        dryRun: true,
        type: built.type,
        payload: built.payload,
        markdown: built.markdown,
        meta: built.meta,
      });
      return;
    }

    if (!isAllowedDiscordWebhookUrl(parsed.data.webhookUrl)) {
      res.status(400).json({
        error:
          'Webhook URL must be an official HTTPS Discord Webhook URL (https://discord.com/api/webhooks/<id>/<token>).',
      });
      return;
    }

    const clientIp = req.ip || req.socket.remoteAddress || 'local';
    if (!checkRateLimit(clientIp)) {
      res.status(429).json({
        error: 'Rate limit exceeded for live Discord webhook dispatch. Try again in a minute.',
      });
      return;
    }

    try {
      const discordRes = await fetch(parsed.data.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(built.payload),
        redirect: 'error',
        signal: AbortSignal.timeout(DISCORD_FETCH_TIMEOUT_MS),
      });

      if (!discordRes.ok) {
        const bodyText = await readBoundedText(discordRes, 1024).catch(() => '');
        res.status(502).json({
          error: `Discord Webhook rejected payload (HTTP ${discordRes.status}).`,
          discordResponse: bodyText.slice(0, 300),
          payload: built.payload,
        });
        return;
      }

      sseHub.broadcast('discord:announced', {
        type: built.type,
        meta: built.meta,
        timestamp: new Date().toISOString(),
      });

      res.json({
        ok: true,
        delivered: true,
        discordStatus: discordRes.status,
        type: built.type,
        payload: built.payload,
        markdown: built.markdown,
        meta: built.meta,
      });
    } catch (err) {
      const error = err as Error;
      const status = error.name === 'TimeoutError' || error.name === 'AbortError' ? 504 : 502;
      res.status(status).json({
        error: `Failed to reach Discord Webhook: ${error.message}`,
        payload: built.payload,
      });
    }
  });

  return router;
}
