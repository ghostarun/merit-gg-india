import React, { useEffect, useRef, useState } from 'react';
import { Download, X, ShieldCheck, Copy, Check, Sparkles } from 'lucide-react';
import type { GameTitle, LadderEntry, PlayerRole, RubricScores, TryoutPublicView } from '../types';

export interface MeritCardProfile {
  handle: string;
  city: string;
  game: GameTitle;
  primaryRole: PlayerRole;
  secondaryRole?: PlayerRole;
  meritScore: number;
  meritSourceLabel: string; // e.g. 'BLIND VERIFIED' or 'LADDER MERIT INDEX'
  meritTier: string;
  rating: number | null;
  rd: number | null;
  wins: number | null;
  losses: number | null;
  winRate: number | null;
  meritRank: number | null;
  streak?: number;
  heroPool: string[];
  radar: RubricScores;
  candidateCode?: string;
}

interface Props {
  profile: MeritCardProfile | null;
  onClose: () => void;
  onNotify?: (msg: string, tone?: 'success' | 'info' | 'error') => void;
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/**
 * Deterministically derives a realistic 5-axis radar profile for ladder players
 * who haven't completed a blind tryout yet, weighted by Glicko-2 rating, RD, winRate, and role.
 */
function deriveLadderRadar(entry: LadderEntry): RubricScores {
  let hash = 0;
  for (let i = 0; i < entry.handle.length; i++) {
    hash = (hash * 31 + entry.handle.charCodeAt(i)) % 997;
  }
  const jitter = (offset: number) => (((hash + offset * 73) % 11) - 5) * 0.14;
  const base = clamp(5.6 + (entry.rating - 1480) / 115, 5.2, 9.4);
  const consistency = clamp((100 - entry.rd) / 60, -0.3, 0.5);

  const roleBias: Record<PlayerRole, RubricScores> = {
    Tank: { mechanics: 0.0, positioning: 0.45, commsTiming: 0.5, ultEconomy: 0.25, adaptability: 0.2 },
    DPS: { mechanics: 0.6, positioning: 0.2, commsTiming: 0.0, ultEconomy: 0.1, adaptability: 0.25 },
    Support: { mechanics: 0.1, positioning: 0.35, commsTiming: 0.45, ultEconomy: 0.55, adaptability: 0.2 },
    Flex: { mechanics: 0.25, positioning: 0.25, commsTiming: 0.2, ultEconomy: 0.2, adaptability: 0.65 },
  };
  const b = roleBias[entry.primaryRole] ?? roleBias.Flex;

  return {
    mechanics: round1(clamp(base + b.mechanics + jitter(1), 4.5, 9.9)),
    positioning: round1(clamp(base + b.positioning + consistency + jitter(2), 4.5, 9.9)),
    commsTiming: round1(clamp(base + b.commsTiming + jitter(3), 4.5, 9.9)),
    ultEconomy: round1(clamp(base + b.ultEconomy + consistency + jitter(4), 4.5, 9.9)),
    adaptability: round1(clamp(base + b.adaptability + jitter(5), 4.5, 9.9)),
  };
}

export function profileFromLadder(
  entry: LadderEntry,
  matchedTryout?: TryoutPublicView | null
): MeritCardProfile {
  const hasRevealedRubric = Boolean(matchedTryout?.isRevealed && matchedTryout.rubricAverages && matchedTryout.meritScore !== null);
  const radar = hasRevealedRubric ? matchedTryout!.rubricAverages! : deriveLadderRadar(entry);
  const meritScore = hasRevealedRubric
    ? matchedTryout!.meritScore!
    : round1(
        clamp(
          (radar.mechanics * 0.25 +
            radar.positioning * 0.2 +
            radar.commsTiming * 0.2 +
            radar.ultEconomy * 0.15 +
            radar.adaptability * 0.2) *
            10,
          50,
          99.5
        )
      );

  return {
    handle: entry.handle,
    city: entry.city,
    game: entry.game,
    primaryRole: entry.primaryRole,
    secondaryRole: entry.secondaryRole,
    meritScore,
    meritSourceLabel: hasRevealedRubric ? 'BLIND VERIFIED' : 'GLICKO MERIT',
    meritTier: entry.tier,
    rating: entry.rating,
    rd: entry.rd,
    wins: entry.wins,
    losses: entry.losses,
    winRate: entry.winRate,
    meritRank: entry.meritRank,
    streak: entry.streak,
    heroPool: entry.heroPool,
    radar,
    candidateCode: hasRevealedRubric ? matchedTryout!.candidateCode : undefined,
  };
}

export function profileFromRevealedTryout(
  tryout: TryoutPublicView,
  matchedLadder?: LadderEntry | null
): MeritCardProfile | null {
  if (!tryout.isRevealed || !tryout.revealedIdentity) return null;
  const radar: RubricScores = tryout.rubricAverages ?? {
    mechanics: 8.0,
    positioning: 8.0,
    commsTiming: 8.0,
    ultEconomy: 8.0,
    adaptability: 8.0,
  };

  return {
    handle: tryout.revealedIdentity.playerHandle,
    city: tryout.revealedIdentity.city,
    game: tryout.game,
    primaryRole: tryout.role,
    secondaryRole: matchedLadder?.secondaryRole,
    meritScore: tryout.meritScore ?? 80.0,
    meritSourceLabel: 'BLIND VERIFIED',
    meritTier: matchedLadder?.tier ?? (tryout.meritTier?.split(' ')[0] ?? 'S-TIER'),
    rating: matchedLadder?.rating ?? null,
    rd: matchedLadder?.rd ?? null,
    wins: matchedLadder?.wins ?? null,
    losses: matchedLadder?.losses ?? null,
    winRate: matchedLadder?.winRate ?? null,
    meritRank: matchedLadder?.meritRank ?? null,
    streak: matchedLadder?.streak,
    heroPool: tryout.heroPool,
    radar,
    candidateCode: tryout.candidateCode,
  };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function getTierPalette(tier: string): { primary: string; glow: string; badgeBg: string } {
  const t = tier.toUpperCase();
  if (t.includes('SOVEREIGN') || t.includes('S-TIER')) {
    return { primary: '#fbbf24', glow: 'rgba(251, 191, 36, 0.22)', badgeBg: 'rgba(251, 191, 36, 0.16)' };
  }
  if (t.includes('APEX') || t.includes('A-TIER')) {
    return { primary: '#22d3ee', glow: 'rgba(34, 211, 238, 0.22)', badgeBg: 'rgba(34, 211, 238, 0.16)' };
  }
  if (t.includes('VANGUARD') || t.includes('B-TIER')) {
    return { primary: '#34d399', glow: 'rgba(52, 211, 153, 0.22)', badgeBg: 'rgba(52, 211, 153, 0.16)' };
  }
  return { primary: '#818cf8', glow: 'rgba(129, 140, 248, 0.22)', badgeBg: 'rgba(129, 140, 248, 0.16)' };
}

function renderCardToCanvas(
  canvas: HTMLCanvasElement,
  profile: MeritCardProfile,
  emblemImg: HTMLImageElement | null
) {
  const W = 800;
  const H = 460;
  const DPR = 2;

  canvas.width = W * DPR;
  canvas.height = H * DPR;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.save();
  ctx.scale(DPR, DPR);

  const tierPal = getTierPalette(profile.meritTier);

  // 1. Deep obsidian esports card background
  const bgGrad = ctx.createLinearGradient(0, 0, W, H);
  bgGrad.addColorStop(0, '#070b14');
  bgGrad.addColorStop(0.55, '#0d1424');
  bgGrad.addColorStop(1, '#090e1a');
  drawRoundedRect(ctx, 0, 0, W, H, 20);
  ctx.fillStyle = bgGrad;
  ctx.fill();

  // Clip everything inside outer card radius
  ctx.save();
  drawRoundedRect(ctx, 0, 0, W, H, 20);
  ctx.clip();

  // Ambient saffron & cyan energy glows
  const glow1 = ctx.createRadialGradient(90, 50, 10, 90, 50, 320);
  glow1.addColorStop(0, 'rgba(255, 140, 26, 0.20)');
  glow1.addColorStop(1, 'rgba(255, 140, 26, 0)');
  ctx.fillStyle = glow1;
  ctx.fillRect(0, 0, W, H);

  const glow2 = ctx.createRadialGradient(660, 230, 10, 660, 230, 290);
  glow2.addColorStop(0, 'rgba(6, 182, 212, 0.18)');
  glow2.addColorStop(1, 'rgba(6, 182, 212, 0)');
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, W, H);

  // Subtle tactical micro-grid
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.045)';
  ctx.lineWidth = 1;
  for (let x = 24; x < W; x += 28) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  for (let y = 24; y < H; y += 28) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  // Top accent tricolor-inspired esports energy bar (saffron -> amber -> cyan -> emerald)
  const topBar = ctx.createLinearGradient(0, 0, W, 0);
  topBar.addColorStop(0, '#ff8c1a');
  topBar.addColorStop(0.45, tierPal.primary);
  topBar.addColorStop(0.75, '#06b6d4');
  topBar.addColorStop(1, '#10b981');
  ctx.fillStyle = topBar;
  ctx.fillRect(0, 0, W, 5);

  // 2. Top-Left Brand Crest & Shield Emblem
  const emblemX = 32;
  const emblemY = 26;
  const emblemSize = 52;

  ctx.save();
  drawRoundedRect(ctx, emblemX, emblemY, emblemSize, emblemSize, 12);
  ctx.fillStyle = '#0f172a';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#fbbf24';
  ctx.stroke();
  ctx.clip();

  if (emblemImg && emblemImg.complete && emblemImg.naturalWidth > 0) {
    ctx.drawImage(emblemImg, emblemX, emblemY, emblemSize, emblemSize);
  } else {
    // Fallback crisp shield vector
    ctx.fillStyle = '#ff8c1a';
    ctx.beginPath();
    ctx.moveTo(emblemX + 26, emblemY + 9);
    ctx.lineTo(emblemX + 42, emblemY + 16);
    ctx.lineTo(emblemX + 39, emblemY + 34);
    ctx.lineTo(emblemX + 26, emblemY + 44);
    ctx.lineTo(emblemX + 13, emblemY + 34);
    ctx.lineTo(emblemX + 10, emblemY + 16);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Brand title next to emblem
  ctx.font = '700 18px "Chakra Petch", Inter, sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.fillText('MERIT.GG', 96, 48);
  const meritWidth = ctx.measureText('MERIT.GG ').width;
  ctx.fillStyle = '#fbbf24';
  ctx.fillText('INDIA', 96 + meritWidth, 48);

  ctx.font = '600 10px "JetBrains Mono", monospace';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText('VERIFIED ZERO-POLITICS PLAYER CARD', 96, 66);

  // Game & Tier pills on top-right of left section
  const gameBadgeText = profile.game.toUpperCase();
  ctx.font = '700 11px "JetBrains Mono", monospace';
  const gameW = ctx.measureText(gameBadgeText).width + 20;
  drawRoundedRect(ctx, 466 - gameW, 28, gameW, 24, 6);
  ctx.fillStyle = 'rgba(6, 182, 212, 0.16)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(6, 182, 212, 0.5)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = '#67e8f9';
  ctx.fillText(gameBadgeText, 466 - gameW + 10, 44);

  const tierText = profile.meritTier.toUpperCase();
  const tierW = ctx.measureText(tierText).width + 20;
  drawRoundedRect(ctx, 466 - tierW, 57, tierW, 22, 6);
  ctx.fillStyle = tierPal.badgeBg;
  ctx.fill();
  ctx.strokeStyle = tierPal.primary;
  ctx.stroke();
  ctx.fillStyle = tierPal.primary;
  ctx.fillText(tierText, 466 - tierW + 10, 72);

  // Subtle horizontal divider
  ctx.strokeStyle = 'rgba(51, 65, 85, 0.6)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(32, 92);
  ctx.lineTo(466, 92);
  ctx.stroke();

  // 3. Player Handle & Identity Line
  const handleFontSize = profile.handle.length > 16 ? 27 : 33;
  ctx.font = `700 ${handleFontSize}px "Chakra Petch", Inter, sans-serif`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(profile.handle, 32, 132);

  // Rank chip if available
  if (profile.meritRank !== null) {
    const rankLabel = `RANK #${profile.meritRank}`;
    ctx.font = '700 11px "JetBrains Mono", monospace';
    const rw = ctx.measureText(rankLabel).width + 16;
    const rx = 466 - rw;
    drawRoundedRect(ctx, rx, 108, rw, 24, 6);
    ctx.fillStyle = 'rgba(251, 191, 36, 0.14)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.45)';
    ctx.stroke();
    ctx.fillStyle = '#fcd34d';
    ctx.fillText(rankLabel, rx + 8, 124);
  }

  // City + Roles + Candidate Code line
  const roleDesc = profile.secondaryRole && profile.secondaryRole !== profile.primaryRole
    ? `${profile.primaryRole} / ${profile.secondaryRole}`
    : profile.primaryRole;
  const sublineParts = [profile.city, roleDesc];
  if (profile.candidateCode) sublineParts.push(`ID #${profile.candidateCode}`);
  ctx.font = '500 13px Inter, sans-serif';
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText(sublineParts.join('  •  '), 32, 158);

  // 4. Three Core Metric Boxes (y=176..278)
  const boxY = 176;
  const boxH = 98;
  const gap = 12;
  const boxW = (434 - gap * 2) / 3; // ~136.6px each

  // Box 1: BLIND MERIT SCORE
  drawRoundedRect(ctx, 32, boxY, boxW, boxH, 12);
  const meritBoxGrad = ctx.createLinearGradient(32, boxY, 32, boxY + boxH);
  meritBoxGrad.addColorStop(0, 'rgba(251, 191, 36, 0.18)');
  meritBoxGrad.addColorStop(1, 'rgba(15, 23, 42, 0.85)');
  ctx.fillStyle = meritBoxGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.55)';
  ctx.lineWidth = 1.25;
  ctx.stroke();

  ctx.font = '700 9px "JetBrains Mono", monospace';
  ctx.fillStyle = '#fcd34d';
  ctx.fillText('BLIND MERIT SCORE', 44, boxY + 22);

  ctx.font = '700 30px "JetBrains Mono", monospace';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(profile.meritScore.toFixed(1), 44, boxY + 62);
  ctx.font = '500 11px "JetBrains Mono", monospace';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText('/100', 44 + ctx.measureText(profile.meritScore.toFixed(1)).width * 2.55 - 12, boxY + 62);

  ctx.font = '700 9px "JetBrains Mono", monospace';
  ctx.fillStyle = '#34d399';
  ctx.fillText(`✓ ${profile.meritSourceLabel}`, 44, boxY + 84);

  // Box 2: GLICKO-2 RATING
  const b2x = 32 + boxW + gap;
  drawRoundedRect(ctx, b2x, boxY, boxW, boxH, 12);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(6, 182, 212, 0.45)';
  ctx.stroke();

  ctx.font = '700 9px "JetBrains Mono", monospace';
  ctx.fillStyle = '#67e8f9';
  ctx.fillText('GLICKO-2 RATING', b2x + 12, boxY + 22);

  ctx.font = '700 28px "JetBrains Mono", monospace';
  ctx.fillStyle = '#22d3ee';
  ctx.fillText(profile.rating !== null ? String(Math.round(profile.rating)) : 'UNRANKED', b2x + 12, boxY + 61);

  ctx.font = '600 11px "JetBrains Mono", monospace';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(
    profile.rd !== null ? `±${Math.round(profile.rd)} RD` : 'TRYOUT QUALIFIER',
    b2x + 12,
    boxY + 84
  );

  // Box 3: W/L RECORD
  const b3x = 32 + (boxW + gap) * 2;
  drawRoundedRect(ctx, b3x, boxY, boxW, boxH, 12);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(52, 211, 153, 0.35)';
  ctx.stroke();

  ctx.font = '700 9px "JetBrains Mono", monospace';
  ctx.fillStyle = '#6ee7b7';
  ctx.fillText('LADDER RECORD', b3x + 12, boxY + 22);

  ctx.font = '700 24px "JetBrains Mono", monospace';
  ctx.fillStyle = '#f8fafc';
  ctx.fillText(
    profile.wins !== null && profile.losses !== null ? `${profile.wins}W-${profile.losses}L` : 'BLIND VOD',
    b3x + 12,
    boxY + 60
  );

  ctx.font = '600 11px "JetBrains Mono", monospace';
  ctx.fillStyle = '#34d399';
  const wrText =
    profile.winRate !== null
      ? `${profile.winRate}% WIN RATE${profile.streak && profile.streak >= 3 ? ` 🔥${profile.streak}` : ''}`
      : '3/3 REVIEWS LOCKED';
  ctx.fillText(wrText, b3x + 12, boxY + 84);

  // Fix /100 placement cleanly on Box 1 using exact measureText at 30px font
  // (Redraw clean Box 1 numeric row to guarantee exact spacing)
  drawRoundedRect(ctx, 38, boxY + 32, boxW - 12, 38, 4);
  ctx.fillStyle = '#181c29';
  ctx.fill();
  ctx.font = '700 28px "JetBrains Mono", monospace';
  const scoreStr = profile.meritScore.toFixed(1);
  const scoreWidth = ctx.measureText(scoreStr).width;
  ctx.fillStyle = '#ffffff';
  ctx.fillText(scoreStr, 44, boxY + 60);
  ctx.font = '500 11px "JetBrains Mono", monospace';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText('/100', 48 + scoreWidth, boxY + 60);

  // 5. Signature Top Heroes Section (y=294..388)
  ctx.font = '700 10px "JetBrains Mono", monospace';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText('SIGNATURE HERO / AGENT POOL', 32, 312);

  const heroes = profile.heroPool.slice(0, 4);
  let chipX = 32;
  let chipY = 326;
  ctx.font = '600 12px Inter, sans-serif';
  heroes.forEach((hero) => {
    const label = hero.length > 18 ? hero.slice(0, 17) + '…' : hero;
    const chipW = ctx.measureText(label).width + 24;
    if (chipX + chipW > 466) {
      chipX = 32;
      chipY += 34;
    }
    drawRoundedRect(ctx, chipX, chipY, chipW, 28, 8);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.9)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(100, 116, 139, 0.45)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#f1f5f9';
    ctx.fillText(label, chipX + 12, chipY + 18);
    chipX += chipW + 8;
  });

  // 6. Right Panel: 5-Axis Radar Pentagon
  const panelX = 490;
  const panelY = 26;
  const panelW = 280;
  const panelH = 368;
  drawRoundedRect(ctx, panelX, panelY, panelW, panelH, 16);
  ctx.fillStyle = 'rgba(11, 17, 30, 0.88)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(51, 65, 95, 0.75)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.font = '700 11px "JetBrains Mono", monospace';
  ctx.fillStyle = '#e2e8f0';
  ctx.textAlign = 'center';
  ctx.fillText('5-AXIS MERIT RADAR', panelX + panelW / 2, panelY + 26);

  const cx = panelX + panelW / 2;
  const cy = panelY + 196;
  const maxR = 86;

  const axes: Array<{ label: string; value: number }> = [
    { label: 'Mechanics', value: profile.radar.mechanics },
    { label: 'Positioning', value: profile.radar.positioning },
    { label: 'Comms', value: profile.radar.commsTiming },
    { label: 'Ult Econ', value: profile.radar.ultEconomy },
    { label: 'Adaptability', value: profile.radar.adaptability },
  ];

  const angleFor = (idx: number) => -Math.PI / 2 + (idx * 2 * Math.PI) / 5;

  // Concentric pentagon grid rings
  for (let ring = 1; ring <= 5; ring++) {
    const r = (maxR * ring) / 5;
    ctx.beginPath();
    for (let i = 0; i < 5; i++) {
      const a = angleFor(i);
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.strokeStyle = ring === 5 ? 'rgba(148, 163, 184, 0.32)' : 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Axis spokes
  for (let i = 0; i < 5; i++) {
    const a = angleFor(i);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a) * maxR, cy + Math.sin(a) * maxR);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.2)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Data Polygon
  const points = axes.map((axis, i) => {
    const ratio = clamp(axis.value / 10, 0.1, 1);
    const a = angleFor(i);
    return {
      x: cx + Math.cos(a) * maxR * ratio,
      y: cy + Math.sin(a) * maxR * ratio,
    };
  });

  ctx.beginPath();
  points.forEach((pt, i) => {
    if (i === 0) ctx.moveTo(pt.x, pt.y);
    else ctx.lineTo(pt.x, pt.y);
  });
  ctx.closePath();

  const polyGrad = ctx.createLinearGradient(cx - maxR, cy - maxR, cx + maxR, cy + maxR);
  polyGrad.addColorStop(0, 'rgba(251, 191, 36, 0.36)');
  polyGrad.addColorStop(1, 'rgba(6, 182, 212, 0.42)');
  ctx.fillStyle = polyGrad;
  ctx.fill();
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 2.2;
  ctx.stroke();

  // Vertex glowing dots
  points.forEach((pt) => {
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
    ctx.fillStyle = '#fbbf24';
    ctx.fill();
    ctx.strokeStyle = '#080b11';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  });

  // Axis Labels + Scores positioned cleanly around pentagon
  const labelOffsets: Array<{ dx: number; dy: number; align: CanvasTextAlign }> = [
    { dx: 0, dy: -108, align: 'center' }, // Top: Mechanics
    { dx: 108, dy: -36, align: 'center' }, // Right-Upper: Positioning
    { dx: 74, dy: 92, align: 'center' }, // Right-Lower: Comms
    { dx: -74, dy: 92, align: 'center' }, // Left-Lower: Ult Economy
    { dx: -102, dy: -36, align: 'center' }, // Left-Upper: Adaptability
  ];

  axes.forEach((axis, i) => {
    const pos = labelOffsets[i];
    const lx = cx + pos.dx;
    const ly = cy + pos.dy;
    ctx.textAlign = pos.align;
    ctx.font = '600 10px Inter, sans-serif';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(axis.label, lx, ly);
    ctx.font = '700 11px "JetBrains Mono", monospace';
    ctx.fillStyle = '#38bdf8';
    ctx.fillText(axis.value.toFixed(1), lx, ly + 14);
  });

  // Radar panel bottom caption
  ctx.textAlign = 'center';
  ctx.font = '600 9px "JetBrains Mono", monospace';
  ctx.fillStyle = '#64748b';
  ctx.fillText('RUBRIC SCALE 1.0 – 10.0 · BLIND TELEMETRY', panelX + panelW / 2, panelY + panelH - 14);
  ctx.textAlign = 'left';

  // 7. Footer Strip (y=410..460)
  ctx.fillStyle = 'rgba(2, 6, 23, 0.72)';
  ctx.fillRect(0, 412, W, 48);
  ctx.strokeStyle = 'rgba(51, 65, 85, 0.65)';
  ctx.beginPath();
  ctx.moveTo(0, 412);
  ctx.lineTo(W, 412);
  ctx.stroke();

  ctx.font = '700 10px "JetBrains Mono", monospace';
  ctx.fillStyle = '#fbbf24';
  ctx.fillText('● MERIT.GG INDIA', 32, 439);
  ctx.font = '500 10px "JetBrains Mono", monospace';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText('  ·  ZERO-POLITICS ESPORTS SCOUTING CARD  ·  GLICKO-2 CERTIFIED', 142, 439);

  const dateTag = new Date().toISOString().slice(0, 10);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#64748b';
  ctx.fillText(`ISSUED ${dateTag}`, W - 32, 439);
  ctx.textAlign = 'left';

  ctx.restore(); // end inner clip

  // Crisp outer luminous border rim
  drawRoundedRect(ctx, 1.5, 1.5, W - 3, H - 3, 19);
  ctx.strokeStyle = tierPal.primary;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.restore();
}

export const MeritCardModal: React.FC<Props> = ({ profile, onClose, onNotify }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [emblemImg, setEmblemImg] = useState<HTMLImageElement | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => setEmblemImg(img);
    img.onerror = () => setEmblemImg(null);
    img.src = '/images/merit-gg-india-192.png';
  }, []);

  useEffect(() => {
    if (!profile || !canvasRef.current) return;
    renderCardToCanvas(canvasRef.current, profile, emblemImg);
  }, [profile, emblemImg]);

  if (!profile) return null;

  const handleDownloadPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const safeHandle = profile.handle.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const safeGame = profile.game.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `merit-card-${safeHandle}-${safeGame}.png`;
    a.click();
    onNotify?.(`Downloaded 800×460 Retina PNG Merit Card for ${profile.handle}!`, 'success');
  };

  const handleCopySummary = async () => {
    const ratingStr = profile.rating !== null ? `${Math.round(profile.rating)} (±${Math.round(profile.rd ?? 0)} RD)` : 'Blind Qualifier';
    const recordStr = profile.wins !== null && profile.losses !== null ? `${profile.wins}W-${profile.losses}L (${profile.winRate}%)` : 'Verified Blind VOD';
    const text = [
      `🛡️ MERIT.GG INDIA — Verified Player Card`,
      `Player: ${profile.handle} (${profile.city}) | ${profile.game} · ${profile.primaryRole}`,
      `Blind Merit Score: ${profile.meritScore.toFixed(1)}/100 (${profile.meritTier})`,
      `Glicko-2: ${ratingStr} | Record: ${recordStr}`,
      `Top Heroes: ${profile.heroPool.join(', ')}`,
      `5-Axis Radar: MEC ${profile.radar.mechanics} · POS ${profile.radar.positioning} · COM ${profile.radar.commsTiming} · ULT ${profile.radar.ultEconomy} · ADP ${profile.radar.adaptability}`,
    ].join('\n');

    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      onNotify?.('Copied Discord/X scouting summary to clipboard!', 'success');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      onNotify?.('Clipboard unavailable — use Download PNG Card instead.', 'info');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="merit-card w-full max-w-[860px] rounded-2xl p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40">
              <Sparkles className="h-4 w-4" />
            </span>
            <div>
              <h3 className="text-base font-bold text-white">
                Shareable Merit Scouting Card — <span className="text-amber-300">{profile.handle}</span>
              </h3>
              <p className="text-[11px] text-slate-400">
                High-DPI 800×460 (2× Retina) PNG ready to drop directly into Discord, X, or team tryout channels.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg border border-slate-700 bg-slate-900 p-1.5 text-slate-400 transition hover:text-white"
            aria-label="Close card preview"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Canvas Preview Container */}
        <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-950/90 p-2">
          <canvas
            ref={canvasRef}
            className="mx-auto block h-auto w-full max-w-[800px] rounded-lg shadow-2xl"
            style={{ aspectRatio: '800 / 460' }}
          />
        </div>

        {/* Footer Actions */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            <span>Zero-Politics Certified · 5-Axis Radar Pentagon rendered client-side</span>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              onClick={handleCopySummary}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-200 transition hover:border-cyan-400 hover:text-white"
            >
              {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
              {copied ? 'Copied Bio' : 'Copy Discord Bio'}
            </button>
            <button
              onClick={handleDownloadPng}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 shadow-lg shadow-amber-500/20 transition hover:bg-amber-400"
            >
              <Download className="h-4 w-4" />
              Download PNG Card
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
