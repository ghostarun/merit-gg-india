import React, { useEffect, useRef, useState } from 'react';
import {
  PenTool,
  Move,
  ArrowUpRight,
  CircleDot,
  Undo2,
  Trash2,
  Download,
  Clock,
  Plus,
  Sparkles,
  MessageSquareText,
  Flame,
  Eye,
  EyeOff,
  Crosshair,
  ShieldAlert,
} from 'lucide-react';
import { api } from '../api';
import type { CoachingNote, GameTitle, TryoutPublicView } from '../types';

interface Props {
  activeGame: GameTitle;
  refreshTick: number;
  onNotify: (msg: string, tone?: 'success' | 'info' | 'error') => void;
}

type ArenaId = 'ilios' | 'kingsrow' | 'ascent' | 'shibuya';
type ToolMode = 'drag' | 'pen' | 'arrow' | 'zone' | 'heatmap';
type HeatmapChannel = 'dive' | 'elim' | 'danger';

interface HeatPoint {
  id: string;
  x: number;
  y: number;
  radius: number;
  intensity: number;
  channel: HeatmapChannel;
}

interface HeatmapPreset {
  id: string;
  label: string;
  arena: ArenaId;
  playTitle: string;
  description: string;
  points: Array<Omit<HeatPoint, 'id'>>;
}

interface HeroToken {
  id: string;
  label: string;
  role: 'T' | 'D' | 'S';
  team: 'A' | 'B';
  x: number;
  y: number;
}

interface StrokeAction {
  type: 'pen' | 'arrow' | 'zone';
  color: string;
  points: Array<{ x: number; y: number }>;
}

const ARENAS: Array<{ id: ArenaId; title: string; subtitle: string; game: GameTitle }> = [
  { id: 'ilios', title: 'Ilios: Well', subtitle: 'Control · High-Ground & Well Pit', game: 'OW2' },
  { id: 'kingsrow', title: "King's Row", subtitle: 'Escort · Choke, Hotel & Streets', game: 'OW2' },
  { id: 'ascent', title: 'Ascent (A / Mid / B)', subtitle: 'Bomb Site · Catwalk & Tree Control', game: 'Valorant' },
  { id: 'shibuya', title: 'Tokyo 2099: Shin-Shibuya', subtitle: 'Convergence · High Bridge & Flank', game: 'Marvel Rivals' },
];

const HERO_PRESETS: Array<{ label: string; role: 'T' | 'D' | 'S'; game: GameTitle }> = [
  { label: 'Ball', role: 'T', game: 'OW2' },
  { label: 'Wint', role: 'T', game: 'OW2' },
  { label: 'Trcr', role: 'D', game: 'OW2' },
  { label: 'Genj', role: 'D', game: 'OW2' },
  { label: 'Ana', role: 'S', game: 'OW2' },
  { label: 'Kiri', role: 'S', game: 'OW2' },
  { label: 'Jett', role: 'D', game: 'Valorant' },
  { label: 'Omen', role: 'S', game: 'Valorant' },
  { label: 'Sova', role: 'T', game: 'Valorant' },
  { label: 'Spdy', role: 'D', game: 'Marvel Rivals' },
  { label: 'Luna', role: 'S', game: 'Marvel Rivals' },
  { label: 'Magn', role: 'T', game: 'Marvel Rivals' },
];

const CANVAS_W = 860;
const CANVAS_H = 500;
const MAX_HEAT_POINTS = 250;
const MAX_PEN_POINTS = 600;

function fitCanvasText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed.trimEnd()}…`;
}

const HEATMAP_CHANNELS: Record<
  HeatmapChannel,
  {
    label: string;
    shortLabel: string;
    badgeClass: string;
    dotColor: string;
    stops: [string, string, string, string];
  }
> = {
  dive: {
    label: 'Dive Pressure',
    shortLabel: 'Dive',
    badgeClass: 'border-amber-400/60 bg-amber-500/20 text-amber-200',
    dotColor: '#f59e0b',
    stops: [
      'rgba(254, 240, 138, 0.85)',
      'rgba(249, 115, 22, 0.62)',
      'rgba(234, 88, 12, 0.24)',
      'rgba(234, 88, 12, 0)',
    ],
  },
  elim: {
    label: 'Elimination Zone',
    shortLabel: 'Elim Zone',
    badgeClass: 'border-rose-400/60 bg-rose-500/20 text-rose-200',
    dotColor: '#f43f5e',
    stops: [
      'rgba(255, 228, 230, 0.85)',
      'rgba(244, 63, 94, 0.68)',
      'rgba(190, 18, 60, 0.26)',
      'rgba(190, 18, 60, 0)',
    ],
  },
  danger: {
    label: 'Danger / Enemy Sightline',
    shortLabel: 'Sightline',
    badgeClass: 'border-purple-400/60 bg-purple-500/20 text-purple-200',
    dotColor: '#a855f7',
    stops: [
      'rgba(233, 213, 255, 0.78)',
      'rgba(168, 85, 247, 0.56)',
      'rgba(56, 189, 248, 0.22)',
      'rgba(56, 189, 248, 0)',
    ],
  },
};

const HEATMAP_PRESETS: HeatmapPreset[] = [
  {
    id: 'ball-piledriver',
    label: 'Ball Piledriver Choke Spots',
    arena: 'ilios',
    playTitle: 'Ilios Well — Ball Piledriver & Backline Isolation',
    description: 'High-impact slam arcs on Coast High Ground, Cafe Corridor & Well Pit edges.',
    points: [
      { x: 585, y: 118, radius: 74, intensity: 0.92, channel: 'dive' },
      { x: 550, y: 190, radius: 68, intensity: 0.85, channel: 'dive' },
      { x: 635, y: 235, radius: 82, intensity: 0.95, channel: 'elim' },
      { x: 615, y: 292, radius: 68, intensity: 0.84, channel: 'elim' },
      { x: 488, y: 250, radius: 66, intensity: 0.8, channel: 'dive' },
      { x: 565, y: 372, radius: 64, intensity: 0.76, channel: 'dive' },
      { x: 705, y: 250, radius: 72, intensity: 0.72, channel: 'danger' },
      { x: 660, y: 155, radius: 60, intensity: 0.66, channel: 'danger' },
    ],
  },
  {
    id: 'control-midfight',
    label: 'Control Point Mid-Fight Density',
    arena: 'ilios',
    playTitle: 'Ilios Well — Control Point Mid-Fight Thermal Density',
    description: 'Peak elimination density around Well Pit corners and opposing high-ground sightlines.',
    points: [
      { x: 372, y: 210, radius: 76, intensity: 0.9, channel: 'elim' },
      { x: 486, y: 215, radius: 76, intensity: 0.92, channel: 'elim' },
      { x: 430, y: 312, radius: 82, intensity: 0.95, channel: 'elim' },
      { x: 430, y: 185, radius: 68, intensity: 0.82, channel: 'dive' },
      { x: 278, y: 132, radius: 66, intensity: 0.74, channel: 'dive' },
      { x: 278, y: 368, radius: 64, intensity: 0.7, channel: 'dive' },
      { x: 585, y: 115, radius: 74, intensity: 0.8, channel: 'danger' },
      { x: 585, y: 382, radius: 74, intensity: 0.78, channel: 'danger' },
    ],
  },
  {
    id: 'ascent-site-a-crossfires',
    label: 'Site A Post-Plant Crossfires',
    arena: 'ascent',
    playTitle: 'Ascent — Site A Post-Plant Crossfires & Retake Danger',
    description: 'Gen/Dice kill zones paired with Tree & Defender Heaven retake sightlines.',
    points: [
      { x: 175, y: 145, radius: 80, intensity: 0.94, channel: 'elim' },
      { x: 245, y: 185, radius: 68, intensity: 0.85, channel: 'elim' },
      { x: 145, y: 215, radius: 62, intensity: 0.78, channel: 'dive' },
      { x: 215, y: 285, radius: 72, intensity: 0.84, channel: 'dive' },
      { x: 350, y: 155, radius: 74, intensity: 0.9, channel: 'danger' },
      { x: 290, y: 86, radius: 70, intensity: 0.86, channel: 'danger' },
      { x: 410, y: 74, radius: 66, intensity: 0.75, channel: 'danger' },
      { x: 395, y: 275, radius: 64, intensity: 0.68, channel: 'dive' },
    ],
  },
];

function renderHeatmapOffscreen(offscreen: HTMLCanvasElement, points: HeatPoint[]) {
  if (offscreen.width !== CANVAS_W || offscreen.height !== CANVAS_H) {
    offscreen.width = CANVAS_W;
    offscreen.height = CANVAS_H;
  }
  const octx = offscreen.getContext('2d');
  if (!octx) return;

  octx.save();
  octx.globalCompositeOperation = 'source-over';
  octx.clearRect(0, 0, CANVAS_W, CANVAS_H);
  if (points.length === 0) {
    octx.restore();
    return;
  }

  octx.globalCompositeOperation = 'screen';

  for (const pt of points) {
    const palette = HEATMAP_CHANNELS[pt.channel];
    const r = Math.max(24, pt.radius);
    const grad = octx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, r);
    grad.addColorStop(0, palette.stops[0]);
    grad.addColorStop(0.32, palette.stops[1]);
    grad.addColorStop(0.68, palette.stops[2]);
    grad.addColorStop(1, palette.stops[3]);

    octx.save();
    octx.globalAlpha = Math.max(0.2, Math.min(1, pt.intensity));
    octx.fillStyle = grad;
    octx.beginPath();
    octx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
    octx.fill();
    octx.restore();
  }
  octx.restore();
}

function compositeHeatmapLayer(
  ctx: CanvasRenderingContext2D,
  offscreen: HTMLCanvasElement | null,
  points: HeatPoint[],
  layerOpacity: number
) {
  if (!offscreen || points.length === 0 || layerOpacity <= 0) return;

  // Composite cached Gaussian thermal map smoothly onto main arena canvas (zero per-frame allocation)
  ctx.save();
  ctx.globalAlpha = layerOpacity;
  ctx.drawImage(offscreen, 0, 0, CANVAS_W, CANVAS_H);

  // Subtle tactical thermal contour rings for crisp readability
  ctx.globalAlpha = Math.min(0.45, layerOpacity * 0.48);
  ctx.setLineDash([4, 4]);
  ctx.lineWidth = 1;
  for (const pt of points) {
    if (pt.intensity >= 0.82) {
      ctx.strokeStyle = HEATMAP_CHANNELS[pt.channel].dotColor;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.radius * 0.42, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function getInitialTokens(arena: ArenaId): HeroToken[] {
  if (arena === 'ascent') {
    return [
      { id: 't1', label: 'Jett', role: 'D', team: 'A', x: 205, y: 360 },
      { id: 't2', label: 'Omen', role: 'S', team: 'A', x: 260, y: 390 },
      { id: 't3', label: 'Sova', role: 'T', team: 'A', x: 355, y: 335 },
      { id: 't4', label: 'Omen', role: 'S', team: 'B', x: 210, y: 155 },
      { id: 't5', label: 'Jett', role: 'D', team: 'B', x: 430, y: 170 },
    ];
  }
  if (arena === 'shibuya') {
    return [
      { id: 't1', label: 'Magn', role: 'T', team: 'A', x: 230, y: 255 },
      { id: 't2', label: 'Spdy', role: 'D', team: 'A', x: 340, y: 145 },
      { id: 't3', label: 'Luna', role: 'S', team: 'A', x: 175, y: 280 },
      { id: 't4', label: 'Magn', role: 'T', team: 'B', x: 560, y: 245 },
      { id: 't5', label: 'Luna', role: 'S', team: 'B', x: 645, y: 210 },
    ];
  }
  return [
    { id: 't1', label: 'Ball', role: 'T', team: 'A', x: 300, y: 175 },
    { id: 't2', label: 'Trcr', role: 'D', team: 'A', x: 345, y: 315 },
    { id: 't3', label: 'Ana', role: 'S', team: 'A', x: 190, y: 250 },
    { id: 't4', label: 'Wint', role: 'T', team: 'B', x: 545, y: 245 },
    { id: 't5', label: 'Ana', role: 'S', team: 'B', x: 660, y: 215 },
    { id: 't6', label: 'Kiri', role: 'S', team: 'B', x: 630, y: 295 },
  ];
}

function drawArenaBackground(ctx: CanvasRenderingContext2D, arena: ArenaId) {
  // Base dark tactical floor
  ctx.fillStyle = '#0b111e';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  // Subtle tactical coordinate grid
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= CANVAS_W; x += 40) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, CANVAS_H);
    ctx.stroke();
  }
  for (let y = 0; y <= CANVAS_H; y += 40) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(CANVAS_W, y);
    ctx.stroke();
  }

  // Outer perimeter wall
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 3;
  ctx.strokeRect(22, 22, CANVAS_W - 44, CANVAS_H - 44);

  if (arena === 'ilios') {
    // Spawns
    drawZoneBox(ctx, 36, 175, 76, 150, 'rgba(6,182,212,0.16)', '#06b6d4', 'TEAM A\nSPAWN');
    drawZoneBox(ctx, 748, 175, 76, 150, 'rgba(244,63,94,0.16)', '#f43f5e', 'TEAM B\nSPAWN');
    // High Ground Ruins & Lighthouse side
    drawStructure(ctx, 185, 60, 170, 75, 'NORTH HIGH GROUND');
    drawStructure(ctx, 505, 60, 170, 75, 'COAST HIGH GROUND');
    drawStructure(ctx, 185, 365, 170, 75, 'WINDMILL FLANK');
    drawStructure(ctx, 505, 365, 170, 75, 'CAFE CORRIDOR');
    // Capture Point + Central Well Pit
    ctx.fillStyle = 'rgba(245, 158, 11, 0.10)';
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2;
    ctx.strokeRect(335, 165, 190, 170);
    ctx.fillRect(335, 165, 190, 170);

    ctx.beginPath();
    ctx.arc(430, 250, 42, 0, Math.PI * 2);
    ctx.fillStyle = '#030712';
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 11px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('WELL PIT', 430, 254);
    ctx.fillStyle = '#f59e0b';
    ctx.fillText('CONTROL POINT', 430, 182);
  } else if (arena === 'kingsrow') {
    drawZoneBox(ctx, 36, 190, 72, 120, 'rgba(6,182,212,0.16)', '#06b6d4', 'ATK\nSPAWN');
    drawZoneBox(ctx, 748, 190, 76, 120, 'rgba(244,63,94,0.16)', '#f43f5e', 'DEF\nSPAWN');
    // Choke Wall
    drawStructure(ctx, 215, 36, 48, 160, 'WALL');
    drawStructure(ctx, 215, 304, 48, 160, 'HOTEL');
    // Statue & Streets buildings
    drawStructure(ctx, 430, 55, 150, 95, 'BOOKSHOP HIGH');
    drawStructure(ctx, 470, 345, 165, 95, 'PUB ALLEY');
    // Payload track curve
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(118, 250);
    ctx.lineTo(355, 250);
    ctx.quadraticCurveTo(430, 250, 450, 210);
    ctx.lineTo(735, 250);
    ctx.stroke();
    ctx.setLineDash([]);
    // Point A Statue
    ctx.beginPath();
    ctx.arc(355, 250, 32, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(245, 158, 11, 0.16)';
    ctx.fill();
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#fcd34d';
    ctx.font = 'bold 11px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('POINT A', 355, 254);
  } else if (arena === 'ascent') {
    // Bomb Site A (left-top) & B (right-top)
    drawZoneBox(ctx, 85, 65, 195, 155, 'rgba(245,158,11,0.12)', '#f59e0b', 'SITE A\n(GEN / DICE)');
    drawZoneBox(ctx, 580, 65, 195, 155, 'rgba(245,158,11,0.12)', '#f59e0b', 'SITE B\n(BOATHOUSE)');
    // Mid Courtyard & Catwalk
    drawStructure(ctx, 315, 110, 75, 100, 'TREE');
    drawStructure(ctx, 470, 110, 75, 100, 'MARKET');
    drawZoneBox(ctx, 345, 240, 170, 115, 'rgba(148,163,184,0.08)', '#64748b', 'MID COURTYARD');
    // Spawns
    drawZoneBox(ctx, 310, 395, 240, 65, 'rgba(6,182,212,0.16)', '#06b6d4', 'ATTACKER SPAWN');
    drawZoneBox(ctx, 330, 32, 200, 50, 'rgba(244,63,94,0.16)', '#f43f5e', 'DEFENDER SPAWN');
  } else {
    // Tokyo 2099: Shin-Shibuya
    drawZoneBox(ctx, 36, 175, 76, 150, 'rgba(6,182,212,0.16)', '#06b6d4', 'TEAM A\nSPAWN');
    drawZoneBox(ctx, 748, 175, 76, 150, 'rgba(244,63,94,0.16)', '#f43f5e', 'TEAM B\nSPAWN');
    drawStructure(ctx, 225, 58, 175, 82, 'SKYBRIDGE FLANK');
    drawStructure(ctx, 470, 350, 180, 92, 'SUBWAY ARCADE');
    // Convergence Plaza
    ctx.beginPath();
    ctx.arc(430, 245, 68, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(236, 72, 153, 0.14)';
    ctx.fill();
    ctx.strokeStyle = '#ec4899';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.fillStyle = '#f9a8d4';
    ctx.font = 'bold 11px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('SHIBUYA CROSSING', 430, 249);
  }
}

function drawZoneBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
  stroke: string,
  label: string
) {
  ctx.fillStyle = fill;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1.8;
  ctx.fillRect(x, y, w, h);
  ctx.strokeRect(x, y, w, h);

  ctx.fillStyle = stroke;
  ctx.font = 'bold 10px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  const lines = label.split('\n');
  lines.forEach((line, i) => {
    ctx.fillText(line, x + w / 2, y + h / 2 - ((lines.length - 1) * 7) + i * 14);
  });
}

function drawStructure(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, label: string) {
  ctx.fillStyle = '#182235';
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 1.8;
  ctx.fillRect(x, y, w, h);
  ctx.strokeRect(x, y, w, h);

  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 10px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText(label, x + w / 2, y + h / 2 + 4);
}

function drawStroke(ctx: CanvasRenderingContext2D, stroke: StrokeAction) {
  if (stroke.points.length < 2) return;
  ctx.save();
  ctx.strokeStyle = stroke.color;
  ctx.fillStyle = stroke.color;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (stroke.type === 'pen') {
    ctx.beginPath();
    ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
    for (let i = 1; i < stroke.points.length; i++) {
      ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
    }
    ctx.stroke();
  } else if (stroke.type === 'arrow') {
    const start = stroke.points[0];
    const end = stroke.points[stroke.points.length - 1];
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(end.x, end.y);
    ctx.stroke();

    const angle = Math.atan2(end.y - start.y, end.x - start.x);
    const headLen = 14;
    ctx.beginPath();
    ctx.moveTo(end.x, end.y);
    ctx.lineTo(end.x - headLen * Math.cos(angle - Math.PI / 6), end.y - headLen * Math.sin(angle - Math.PI / 6));
    ctx.lineTo(end.x - headLen * Math.cos(angle + Math.PI / 6), end.y - headLen * Math.sin(angle + Math.PI / 6));
    ctx.closePath();
    ctx.fill();
  } else if (stroke.type === 'zone') {
    const start = stroke.points[0];
    const end = stroke.points[stroke.points.length - 1];
    const r = Math.max(18, Math.hypot(end.x - start.x, end.y - start.y));
    ctx.beginPath();
    ctx.arc(start.x, start.y, r, 0, Math.PI * 2);
    ctx.globalAlpha = 0.18;
    ctx.fill();
    ctx.globalAlpha = 0.9;
    ctx.setLineDash([6, 4]);
    ctx.stroke();
  }

  ctx.restore();
}

function drawToken(ctx: CanvasRenderingContext2D, token: HeroToken, selected: boolean) {
  ctx.save();
  const isA = token.team === 'A';
  ctx.beginPath();
  ctx.arc(token.x, token.y, 19, 0, Math.PI * 2);
  ctx.fillStyle = isA ? '#083344' : '#4c0519';
  ctx.fill();
  ctx.lineWidth = selected ? 3.5 : 2.5;
  ctx.strokeStyle = selected ? '#facc15' : isA ? '#22d3ee' : '#fb7185';
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 11px "Chakra Petch", Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(token.label, token.x, token.y + 4);

  // Small role pip
  ctx.beginPath();
  ctx.arc(token.x + 14, token.y - 14, 7, 0, Math.PI * 2);
  ctx.fillStyle = isA ? '#06b6d4' : '#f43f5e';
  ctx.fill();
  ctx.fillStyle = '#090c12';
  ctx.font = 'bold 9px "JetBrains Mono", monospace';
  ctx.fillText(token.role, token.x + 14, token.y - 11);
  ctx.restore();
}

function formatTs(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const WhiteboardModule: React.FC<Props> = ({ activeGame, refreshTick, onNotify }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const heatmapOffscreenRef = useRef<HTMLCanvasElement | null>(null);
  const [arena, setArena] = useState<ArenaId>('ilios');
  const [tool, setTool] = useState<ToolMode>('arrow');
  const [color, setColor] = useState('#f59e0b');
  const [spawnTeam, setSpawnTeam] = useState<'A' | 'B'>('A');
  const [tokens, setTokens] = useState<HeroToken[]>(() => getInitialTokens('ilios'));
  const [strokes, setStrokes] = useState<StrokeAction[]>([
    {
      type: 'arrow',
      color: '#22d3ee',
      points: [
        { x: 300, y: 175 },
        { x: 635, y: 215 },
      ],
    },
    {
      type: 'arrow',
      color: '#f59e0b',
      points: [
        { x: 345, y: 315 },
        { x: 610, y: 285 },
      ],
    },
  ]);
  const [draftStroke, setDraftStroke] = useState<StrokeAction | null>(null);
  const [draggingTokenId, setDraggingTokenId] = useState<string | null>(null);
  const [playTitle, setPlayTitle] = useState('Chennai Ball-Tracer Backline Isolation');
  const [boardDirty, setBoardDirty] = useState(false);
  const [pendingSwitch, setPendingSwitch] = useState<
    | { kind: 'arena'; arena: ArenaId; label: string }
    | { kind: 'preset'; preset: HeatmapPreset; label: string }
    | null
  >(null);

  // v3 Positional Kill / Dive Pressure Heatmap Layer
  const [heatmapPanelOpen, setHeatmapPanelOpen] = useState(true);
  const [showHeatmap, setShowHeatmap] = useState(true);
  const [heatChannel, setHeatChannel] = useState<HeatmapChannel>('dive');
  const [heatRadius, setHeatRadius] = useState(72);
  const [heatOpacity, setHeatOpacity] = useState(0.78);
  const [heatPoints, setHeatPoints] = useState<HeatPoint[]>(() =>
    HEATMAP_PRESETS[0].points.map((p, idx) => ({ ...p, id: `hp-init-${idx}` }))
  );
  const isPaintingHeatRef = useRef(false);
  const lastHeatPaintRef = useRef<{ x: number; y: number } | null>(null);

  // Timestamped VOD Coaching Notes
  const [notes, setNotes] = useState<CoachingNote[]>([]);
  const [tryouts, setTryouts] = useState<TryoutPublicView[]>([]);
  const [filterTryoutId, setFilterTryoutId] = useState<string>('');
  const [noteForm, setNoteForm] = useState({
    tryoutId: '',
    minutes: 2,
    seconds: 15,
    category: 'Positioning' as CoachingNote['category'],
    author: 'Coach_Tarun',
    note: '',
  });

  const loadNotesAndTryouts = async () => {
    try {
      const [nRes, tRes] = await Promise.all([api.getNotes(filterTryoutId || undefined), api.getTryouts()]);
      setNotes(nRes.notes);
      setTryouts(tRes.tryouts);
      if (!noteForm.tryoutId && tRes.tryouts.length > 0) {
        setNoteForm((f) => ({ ...f, tryoutId: tRes.tryouts[0].id }));
      }
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  useEffect(() => {
    loadNotesAndTryouts();
  }, [filterTryoutId, refreshTick]);

  // Cleanup pooled offscreen heatmap canvas backing store on unmount
  useEffect(() => {
    return () => {
      if (heatmapOffscreenRef.current) {
        heatmapOffscreenRef.current.width = 0;
        heatmapOffscreenRef.current.height = 0;
        heatmapOffscreenRef.current = null;
      }
    };
  }, []);

  // Re-render pooled offscreen thermal layer ONLY when heatPoints change (zero allocation per frame)
  useEffect(() => {
    if (!heatmapOffscreenRef.current) {
      heatmapOffscreenRef.current = document.createElement('canvas');
    }
    renderHeatmapOffscreen(heatmapOffscreenRef.current, heatPoints);
  }, [heatPoints]);

  // Redraw HiDPI canvas via requestAnimationFrame whenever state changes
  useEffect(() => {
    const rafId = window.requestAnimationFrame(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      const targetW = Math.round(CANVAS_W * dpr);
      const targetH = Math.round(CANVAS_H * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawArenaBackground(ctx, arena);
      if (showHeatmap && heatPoints.length > 0) {
        compositeHeatmapLayer(ctx, heatmapOffscreenRef.current, heatPoints, heatOpacity);
      }
      for (const s of strokes) drawStroke(ctx, s);
      if (draftStroke) drawStroke(ctx, draftStroke);
      for (const t of tokens) drawToken(ctx, t, t.id === draggingTokenId);
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [arena, tokens, strokes, draftStroke, draggingTokenId, showHeatmap, heatPoints, heatOpacity]);

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: CANVAS_W / 2, y: CANVAS_H / 2 };
    const rect = canvas.getBoundingClientRect();
    const rawX = rect.width > 0 ? ((e.clientX - rect.left) / rect.width) * CANVAS_W : CANVAS_W / 2;
    const rawY = rect.height > 0 ? ((e.clientY - rect.top) / rect.height) * CANVAS_H : CANVAS_H / 2;
    return {
      x: Math.max(8, Math.min(CANVAS_W - 8, rawX)),
      y: Math.max(8, Math.min(CANVAS_H - 8, rawY)),
    };
  };

  const stampHeatPoint = (pt: { x: number; y: number }, intensity = 0.85) => {
    setShowHeatmap(true);
    setBoardDirty(true);
    setHeatPoints((prev) => {
      const nextPoint: HeatPoint = {
        id: `hp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        x: Math.max(24, Math.min(CANVAS_W - 24, pt.x)),
        y: Math.max(24, Math.min(CANVAS_H - 24, pt.y)),
        radius: heatRadius,
        intensity,
        channel: heatChannel,
      };
      if (prev.length >= MAX_HEAT_POINTS) {
        return [...prev.slice(prev.length - MAX_HEAT_POINTS + 1), nextPoint];
      }
      return [...prev, nextPoint];
    });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = getCanvasPoint(e);
    // Allow dragging tokens directly if clicking directly on a token in drag mode (or any mode if exact hit & shift held)
    const hitToken = [...tokens].reverse().find((t) => Math.hypot(t.x - pt.x, t.y - pt.y) <= 21);
    if (tool === 'drag' || (hitToken && e.shiftKey)) {
      if (hitToken) {
        setDraggingTokenId(hitToken.id);
        setBoardDirty(true);
        (e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId);
      }
      return;
    }

    if (tool === 'heatmap') {
      isPaintingHeatRef.current = true;
      lastHeatPaintRef.current = pt;
      stampHeatPoint(pt, 0.88);
      (e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId);
      return;
    }

    setDraftStroke({
      type: tool,
      color,
      points: [pt, pt],
    });
    (e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = getCanvasPoint(e);
    if (draggingTokenId) {
      setTokens((prev) =>
        prev.map((t) =>
          t.id === draggingTokenId
            ? { ...t, x: Math.max(30, Math.min(CANVAS_W - 30, pt.x)), y: Math.max(30, Math.min(CANVAS_H - 30, pt.y)) }
            : t
        )
      );
      return;
    }
    if (isPaintingHeatRef.current && tool === 'heatmap') {
      const last = lastHeatPaintRef.current;
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 26) {
        lastHeatPaintRef.current = pt;
        stampHeatPoint(pt, 0.72);
      }
      return;
    }
    if (draftStroke) {
      if (draftStroke.type === 'pen') {
        const lastPt = draftStroke.points[draftStroke.points.length - 1];
        if (
          draftStroke.points.length < MAX_PEN_POINTS &&
          (!lastPt || Math.hypot(pt.x - lastPt.x, pt.y - lastPt.y) >= 3)
        ) {
          setDraftStroke({ ...draftStroke, points: [...draftStroke.points, pt] });
        }
      } else {
        setDraftStroke({ ...draftStroke, points: [draftStroke.points[0], pt] });
      }
    }
  };

  const handlePointerUp = (e?: React.PointerEvent<HTMLCanvasElement>) => {
    if (e) {
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore if pointer already released
      }
    }
    if (draggingTokenId) {
      setDraggingTokenId(null);
    }
    if (isPaintingHeatRef.current) {
      isPaintingHeatRef.current = false;
      lastHeatPaintRef.current = null;
    }
    if (draftStroke) {
      setStrokes((prev) => [...prev, draftStroke]);
      setBoardDirty(true);
      setDraftStroke(null);
    }
  };

  const commitArenaSwitch = (next: ArenaId) => {
    setArena(next);
    setTokens(getInitialTokens(next));
    setStrokes([]);
    setHeatPoints([]);
    setBoardDirty(false);
    setPendingSwitch(null);
    const info = ARENAS.find((a) => a.id === next)!;
    setPlayTitle(`${info.title} — Default Execute`);
  };

  const commitHeatmapPreset = (preset: HeatmapPreset) => {
    if (arena !== preset.arena) {
      setArena(preset.arena);
      setTokens(getInitialTokens(preset.arena));
      setStrokes([]);
    }
    setPlayTitle(preset.playTitle);
    setShowHeatmap(true);
    setHeatPoints(
      preset.points.map((p, idx) => ({
        ...p,
        id: `hp-${preset.id}-${idx}-${Date.now()}`,
      }))
    );
    setBoardDirty(false);
    setPendingSwitch(null);
    onNotify(`Loaded thermal heatmap preset: "${preset.label}"`, 'success');
  };

  const switchArena = (next: ArenaId) => {
    if (next === arena) return;
    if (strokes.length > 0 || boardDirty) {
      const info = ARENAS.find((a) => a.id === next)!;
      setPendingSwitch({ kind: 'arena', arena: next, label: info.title });
      return;
    }
    commitArenaSwitch(next);
  };

  const applyHeatmapPreset = (preset: HeatmapPreset) => {
    const wipesArenaInk = arena !== preset.arena && (strokes.length > 0 || boardDirty);
    const wipesCustomHeat = arena === preset.arena && boardDirty && heatPoints.length > 0;
    if (wipesArenaInk || wipesCustomHeat) {
      setPendingSwitch({ kind: 'preset', preset, label: preset.label });
      return;
    }
    commitHeatmapPreset(preset);
  };

  const spawnHeroToken = (label: string, role: 'T' | 'D' | 'S') => {
    const offset = (tokens.length % 5) * 26;
    setTokens((prev) => [
      ...prev,
      {
        id: `tok-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        label,
        role,
        team: spawnTeam,
        x: spawnTeam === 'A' ? 160 + offset : 690 - offset,
        y: 130 + offset,
      },
    ]);
    setBoardDirty(true);
    setTool('drag');
  };

  const exportPlaybookPng = () => {
    const srcCanvas = canvasRef.current;
    if (!srcCanvas) return;

    const dpr = Math.max(2, Math.min(window.devicePixelRatio || 1, 3));
    const outW = CANVAS_W + 40;
    const outH = CANVAS_H + 110;
    const out = document.createElement('canvas');
    out.width = Math.round(outW * dpr);
    out.height = Math.round(outH * dpr);
    const ctx = out.getContext('2d');
    if (!ctx) {
      onNotify('Unable to initialize HiDPI PNG canvas export.', 'error');
      return;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#070a10';
    ctx.fillRect(0, 0, outW, outH);

    // Branded Header (HiDPI crisp + width-capped truncation so long titles never clip off-canvas)
    const maxTextWidth = outW - 40;
    const arenaInfo = ARENAS.find((a) => a.id === arena)!;
    ctx.fillStyle = '#f59e0b';
    ctx.font = 'bold 18px "Chakra Petch", Inter, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(fitCanvasText(ctx, 'MERIT.GG INDIA // TACTICAL PLAYBOOK CARD', maxTextWidth), 20, 32, maxTextWidth);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 14px Inter, sans-serif';
    const subtitle = `${playTitle.trim() || 'Untitled Play'}  ·  ${arenaInfo.title} (${arenaInfo.game})`;
    ctx.fillText(fitCanvasText(ctx, subtitle, maxTextWidth), 20, 56, maxTextWidth);

    ctx.drawImage(srcCanvas, 20, 72, CANVAS_W, CANVAS_H);

    ctx.fillStyle = '#64748b';
    ctx.font = '11px "JetBrains Mono", monospace';
    const heatSuffix =
      showHeatmap && heatPoints.length > 0
        ? `  |  THERMAL HEATMAP: DIVE (AMBER) · ELIM (CRIMSON) · SIGHTLINE (VIOLET) [${heatPoints.length} NODES]`
        : '  |  ZERO-POLITICS MERIT COACHING LAB';
    const footerText = `TEAM A (CYAN) vs TEAM B (CRIMSON)${heatSuffix}`;
    ctx.fillText(fitCanvasText(ctx, footerText, maxTextWidth), 20, outH - 14, maxTextWidth);

    const filename = `merit-gg-${arena}-playbook.png`;
    out.toBlob((blob) => {
      out.width = 0;
      out.height = 0;
      if (!blob) {
        onNotify('PNG encoding failed. Please retry export.', 'error');
        return;
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.download = filename;
      link.href = url;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      onNotify(
        showHeatmap && heatPoints.length > 0
          ? `Exported HiDPI (${dpr}x) ${filename} Playbook Card (with Gaussian Heatmap layer)!`
          : `Exported HiDPI (${dpr}x) ${filename} Playbook Card!`,
        'success'
      );
    }, 'image/png');
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteForm.note.trim()) return;
    const arenaInfo = ARENAS.find((a) => a.id === arena)!;
    try {
      await api.addNote({
        tryoutId: noteForm.tryoutId || null,
        game: arenaInfo.game,
        mapName: arenaInfo.title,
        timestampSec: Number(noteForm.minutes) * 60 + Number(noteForm.seconds),
        category: noteForm.category,
        author: noteForm.author,
        note: noteForm.note,
      });
      setNoteForm((f) => ({ ...f, note: '' }));
      onNotify('Timestamped coaching note synced to VOD board.', 'success');
      await loadNotesAndTryouts();
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  const handleDeleteNote = async (id: string) => {
    try {
      await api.deleteNote(id);
      await loadNotesAndTryouts();
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-2xl font-bold text-white">
            <PenTool className="h-6 w-6 text-purple-400" />
            2D Tactical Whiteboard &amp; Timestamped VOD Coaching
          </h2>
          <p className="text-xs text-slate-400">
            Drag hero/agent tokens, sketch dive paths &amp; ult zones on top-down arenas, export a branded PNG playbook card, and link timestamped notes to Blind Tryout VODs.
          </p>
        </div>
        <button
          onClick={exportPlaybookPng}
          className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 shadow-lg shadow-amber-500/20 hover:bg-amber-400"
        >
          <Download className="h-4 w-4" />
          1-Click Export PNG Playbook Card
        </button>
      </div>

      {/* Main Split: Canvas Left + VOD Coaching Board Right */}
      <div className="grid gap-5 xl:grid-cols-12">
        {/* Left: Canvas Studio */}
        <div className="merit-card space-y-4 rounded-2xl p-4 xl:col-span-8">
          {/* Arena Selector + Play Name */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {ARENAS.map((a) => (
                <button
                  key={a.id}
                  onClick={() => switchArena(a.id)}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                    arena === a.id
                      ? 'border-purple-400 bg-purple-500/20 text-purple-200'
                      : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
                  }`}
                >
                  {a.title}
                </button>
              ))}
            </div>

            <input
              value={playTitle}
              onChange={(e) => setPlayTitle(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-semibold text-amber-200 sm:w-64"
              placeholder="Playbook Title..."
            />
          </div>

          {/* Drawing Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/80 p-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: 'drag' as ToolMode, label: 'Move Tokens', icon: Move },
                { id: 'arrow' as ToolMode, label: 'Dive Arrow', icon: ArrowUpRight },
                { id: 'pen' as ToolMode, label: 'Freehand', icon: PenTool },
                { id: 'zone' as ToolMode, label: 'Ult / Smoke', icon: CircleDot },
              ].map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    onClick={() => setTool(t.id)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                      tool === t.id
                        ? 'bg-purple-500 text-white'
                        : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {t.label}
                  </button>
                );
              })}

              <button
                onClick={() => {
                  const nextOpen = !heatmapPanelOpen;
                  setHeatmapPanelOpen(nextOpen);
                  if (nextOpen) {
                    setTool('heatmap');
                    setShowHeatmap(true);
                  } else if (tool === 'heatmap') {
                    setTool('arrow');
                  }
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${
                  tool === 'heatmap'
                    ? 'border-amber-400 bg-gradient-to-r from-amber-500 to-rose-500 text-slate-950 shadow-md shadow-amber-500/20'
                    : heatmapPanelOpen
                    ? 'border-amber-500/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                    : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-amber-400/50 hover:text-amber-200'
                }`}
              >
                <Flame className="h-3.5 w-3.5" />
                Heatmap Paint &amp; Presets
              </button>
            </div>

            <div className="flex items-center gap-2">
              {['#f59e0b', '#22d3ee', '#f43f5e', '#10b981', '#c084fc'].map((swatch) => (
                <button
                  key={swatch}
                  onClick={() => setColor(swatch)}
                  className={`h-5 w-5 rounded-full border-2 ${
                    color === swatch ? 'border-white scale-110' : 'border-slate-800'
                  }`}
                  style={{ backgroundColor: swatch }}
                  title={`Ink ${swatch}`}
                />
              ))}
              <div className="mx-1 h-5 w-px bg-slate-800" />
              <button
                onClick={() => setStrokes((s) => s.slice(0, -1))}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-300 hover:text-white"
              >
                <Undo2 className="h-3.5 w-3.5" />
                Undo
              </button>
              <button
                onClick={() => setStrokes([])}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-rose-300 hover:border-rose-500"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear Ink
              </button>
            </div>
          </div>

          {/* v3 Positional Kill / Dive Pressure Heatmap Control Studio */}
          {heatmapPanelOpen && (
            <div className="space-y-2.5 rounded-xl border border-amber-500/30 bg-gradient-to-r from-amber-950/20 via-slate-950/90 to-rose-950/20 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-amber-300">
                    <Flame className="h-3.5 w-3.5" />
                    Thermal Brush:
                  </span>
                  {(
                    [
                      { id: 'dive' as HeatmapChannel, icon: Flame },
                      { id: 'elim' as HeatmapChannel, icon: Crosshair },
                      { id: 'danger' as HeatmapChannel, icon: ShieldAlert },
                    ] as const
                  ).map(({ id, icon: Icon }) => {
                    const cfg = HEATMAP_CHANNELS[id];
                    const active = tool === 'heatmap' && heatChannel === id;
                    return (
                      <button
                        key={id}
                        onClick={() => {
                          setHeatChannel(id);
                          setTool('heatmap');
                          setShowHeatmap(true);
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                          active
                            ? `${cfg.badgeClass} ring-1 ring-white/40`
                            : 'border-slate-700 bg-slate-900/90 text-slate-300 hover:border-slate-500'
                        }`}
                      >
                        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: cfg.dotColor }} />
                        <Icon className="h-3 w-3" />
                        {cfg.label}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <label className="flex items-center gap-1.5 text-slate-400">
                    <span>Radius</span>
                    <input
                      type="range"
                      min={42}
                      max={110}
                      value={heatRadius}
                      onChange={(e) => setHeatRadius(Number(e.target.value))}
                      className="w-16 accent-amber-400"
                    />
                  </label>
                  <label className="flex items-center gap-1.5 text-slate-400">
                    <span>Heat</span>
                    <input
                      type="range"
                      min={30}
                      max={100}
                      value={Math.round(heatOpacity * 100)}
                      onChange={(e) => setHeatOpacity(Number(e.target.value) / 100)}
                      className="w-16 accent-rose-400"
                    />
                  </label>
                  <button
                    onClick={() => setShowHeatmap((v) => !v)}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-semibold ${
                      showHeatmap
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                        : 'border-slate-700 bg-slate-900 text-slate-400'
                    }`}
                  >
                    {showHeatmap ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                    {showHeatmap ? `Layer ON (${heatPoints.length})` : 'Layer OFF'}
                  </button>
                  <button
                    onClick={() => setHeatPoints((prev) => prev.slice(0, -1))}
                    disabled={heatPoints.length === 0}
                    className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-slate-300 hover:text-white disabled:opacity-40"
                    title="Undo last hotspot"
                  >
                    Undo Heat
                  </button>
                  <button
                    onClick={() => setHeatPoints([])}
                    disabled={heatPoints.length === 0}
                    className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-rose-300 hover:border-rose-500 disabled:opacity-40"
                  >
                    Clear Heat
                  </button>
                </div>
              </div>

              {/* 1-Click Authentic Preset Heatmaps */}
              <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-800/80 pt-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  1-Click Pro Presets:
                </span>
                {HEATMAP_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    onClick={() => applyHeatmapPreset(preset)}
                    title={preset.description}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/35 bg-slate-900/90 px-2.5 py-1 text-[11px] font-semibold text-amber-200 transition hover:border-amber-400 hover:bg-amber-500/20"
                  >
                    <Sparkles className="h-3 w-3 text-amber-400" />
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Confirmation Bar before wiping drawn strokes / custom edits */}
          {pendingSwitch && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/50 bg-amber-950/35 px-3.5 py-2.5 text-xs text-amber-100">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 shrink-0 text-amber-400" />
                <span>
                  {pendingSwitch.kind === 'arena'
                    ? `Switch arena to "${pendingSwitch.label}"? This will clear ${strokes.length} drawn stroke(s) and reset tokens/heatmap.`
                    : `Load preset "${pendingSwitch.label}"? This will replace your current board edits (${strokes.length} stroke(s), ${heatPoints.length} heat node(s)).`}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPendingSwitch(null)}
                  className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-300 hover:text-white"
                >
                  Keep Current Play
                </button>
                <button
                  type="button"
                  onClick={() =>
                    pendingSwitch.kind === 'arena'
                      ? commitArenaSwitch(pendingSwitch.arena)
                      : commitHeatmapPreset(pendingSwitch.preset)
                  }
                  className="rounded-lg bg-amber-500 px-3 py-1 text-[11px] font-bold text-slate-950 hover:bg-amber-400"
                >
                  Discard &amp; Switch
                </button>
              </div>
            </div>
          )}

          {/* Interactive HTML5 Canvas (HiDPI DPR scaled, pointer-cancel safe) */}
          <div className="overflow-hidden rounded-xl border border-slate-700 bg-[#0b111e] shadow-inner">
            <canvas
              ref={canvasRef}
              width={CANVAS_W}
              height={CANVAS_H}
              style={{ aspectRatio: `${CANVAS_W} / ${CANVAS_H}` }}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              onLostPointerCapture={handlePointerUp}
              className={`block w-full touch-none ${tool === 'drag' ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'}`}
            />
          </div>

          {/* Hero Token Spawner Dock */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Spawn Token:</span>
              <button
                onClick={() => setSpawnTeam('A')}
                className={`rounded px-2 py-0.5 text-[11px] font-bold ${
                  spawnTeam === 'A' ? 'bg-cyan-500 text-slate-950' : 'bg-slate-800 text-cyan-300'
                }`}
              >
                Team A
              </button>
              <button
                onClick={() => setSpawnTeam('B')}
                className={`rounded px-2 py-0.5 text-[11px] font-bold ${
                  spawnTeam === 'B' ? 'bg-rose-500 text-white' : 'bg-slate-800 text-rose-300'
                }`}
              >
                Team B
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {HERO_PRESETS.map((h) => (
                <button
                  key={`${h.game}-${h.label}`}
                  onClick={() => spawnHeroToken(h.label, h.role)}
                  className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] font-semibold text-slate-200 hover:border-amber-400 hover:text-amber-300"
                >
                  +{h.label}
                </button>
              ))}
              <button
                onClick={() => setTokens(getInitialTokens(arena))}
                className="rounded-md border border-slate-800 px-2 py-1 text-[11px] text-slate-400 hover:text-white"
              >
                Reset Tokens
              </button>
            </div>
          </div>
        </div>

        {/* Right: Timestamped VOD Coaching Notes Board */}
        <div className="merit-card flex flex-col justify-between rounded-2xl p-4 xl:col-span-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-base font-bold text-white">
                <MessageSquareText className="h-4 w-4 text-amber-400" />
                Timestamped VOD Notes
              </h3>
              <select
                value={filterTryoutId}
                onChange={(e) => setFilterTryoutId(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-slate-200"
              >
                <option value="">All VODs</option>
                {tryouts.map((t) => (
                  <option key={t.id} value={t.id}>
                    #{t.candidateCode} ({t.game})
                  </option>
                ))}
              </select>
            </div>

            {/* Notes List */}
            <div className="max-h-[340px] space-y-2.5 overflow-y-auto pr-1">
              {notes.length === 0 ? (
                <div className="rounded-xl border border-slate-800 p-4 text-center text-xs text-slate-500">
                  No timestamped coaching notes yet.
                </div>
              ) : (
                notes.map((n) => (
                  <div key={n.id} className="group rounded-xl border border-slate-800 bg-slate-900/80 p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono-num inline-flex items-center gap-1 rounded bg-amber-500/20 px-1.5 py-0.5 text-[11px] font-bold text-amber-300">
                          <Clock className="h-3 w-3" />
                          {formatTs(n.timestampSec)}
                        </span>
                        {n.candidateCode && (
                          <span className="font-mono-num rounded bg-cyan-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-300">
                            #{n.candidateCode}
                          </span>
                        )}
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                          {n.category}
                        </span>
                      </div>
                      <button
                        onClick={() => handleDeleteNote(n.id)}
                        className="text-slate-600 opacity-0 transition hover:text-rose-400 group-hover:opacity-100"
                        title="Delete note"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <p className="mt-1.5 leading-relaxed text-slate-200">{n.note}</p>
                    <div className="mt-1.5 flex items-center justify-between text-[10px] text-slate-500">
                      <span>{n.mapName}</span>
                      <span>by {n.author}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Add Note Form */}
          <form onSubmit={handleAddNote} className="mt-4 space-y-2.5 border-t border-slate-800 pt-4">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-200">
              <Sparkles className="h-3.5 w-3.5 text-purple-400" />
              Log New Timestamped VOD Callout
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={noteForm.tryoutId}
                onChange={(e) => setNoteForm({ ...noteForm, tryoutId: e.target.value })}
                className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
              >
                <option value="">General Playbook</option>
                {tryouts.map((t) => (
                  <option key={t.id} value={t.id}>
                    #{t.candidateCode} · {t.role}
                  </option>
                ))}
              </select>
              <select
                value={noteForm.category}
                onChange={(e) => setNoteForm({ ...noteForm, category: e.target.value as CoachingNote['category'] })}
                className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
              >
                <option value="Positioning">Positioning</option>
                <option value="Ult Economy">Ult Economy</option>
                <option value="Comms">Comms</option>
                <option value="Micro">Micro</option>
                <option value="Comp">Comp</option>
              </select>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <input
                type="number"
                min={0}
                max={90}
                value={noteForm.minutes}
                onChange={(e) => setNoteForm({ ...noteForm, minutes: Number(e.target.value) })}
                className="font-mono-num rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                placeholder="Min"
              />
              <input
                type="number"
                min={0}
                max={59}
                value={noteForm.seconds}
                onChange={(e) => setNoteForm({ ...noteForm, seconds: Number(e.target.value) })}
                className="font-mono-num rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                placeholder="Sec"
              />
              <input
                value={noteForm.author}
                onChange={(e) => setNoteForm({ ...noteForm, author: e.target.value })}
                className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                placeholder="Coach"
              />
            </div>
            <textarea
              rows={2}
              required
              value={noteForm.note}
              onChange={(e) => setNoteForm({ ...noteForm, note: e.target.value })}
              placeholder="e.g. Great piledriver timing synced with Tracer pulse bomb..."
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            />
            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-purple-500 py-2 text-xs font-bold text-white hover:bg-purple-400"
            >
              <Plus className="h-4 w-4" />
              Save Timestamped Note
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
