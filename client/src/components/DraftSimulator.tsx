import React, { useEffect, useMemo, useState } from 'react';
import {
  Swords,
  Ban,
  Shield,
  Crosshair,
  HeartPulse,
  Timer,
  Undo2,
  RotateCcw,
  Download,
  Copy,
  Check,
  AlertTriangle,
  CheckCircle2,
  Sparkles,
  Play,
  Pause,
  Search,
  Zap,
} from 'lucide-react';
import type { GameTitle } from '../types';

export type DraftRoleKey = 'TANK' | 'DPS' | 'SUPPORT';

interface DraftHero {
  id: string;
  name: string;
  role: DraftRoleKey;
  subRole: string;
  abbr: string;
  accent: string;
  tags: string[]; // Dive, Brawl, Poke, Controller, Anti-Dive, Rush, Pick, Shield, Sustain, Flank, Anchor
}

interface DraftStep {
  team: 'A' | 'B';
  action: 'BAN' | 'PICK';
  label: string;
}

interface DraftActionLog {
  stepIndex: number;
  team: 'A' | 'B';
  action: 'BAN' | 'PICK';
  hero: DraftHero;
}

interface Props {
  activeGame: GameTitle;
  onSelectGame?: (game: GameTitle) => void;
  onNotify: (msg: string, tone?: 'success' | 'info' | 'error') => void;
}

const ROLE_META_BY_GAME: Record<
  GameTitle,
  Record<DraftRoleKey, { title: string; short: string; idealMin: number; idealMax: number }>
> = {
  OW2: {
    TANK: { title: 'Tank', short: 'Tank', idealMin: 1, idealMax: 1 },
    DPS: { title: 'Damage (DPS)', short: 'DPS', idealMin: 2, idealMax: 2 },
    SUPPORT: { title: 'Support', short: 'Support', idealMin: 2, idealMax: 2 },
  },
  Valorant: {
    TANK: { title: 'Initiator / Sentinel', short: 'Init/Sent', idealMin: 2, idealMax: 3 },
    DPS: { title: 'Duelist', short: 'Duelist', idealMin: 1, idealMax: 2 },
    SUPPORT: { title: 'Controller', short: 'Controller', idealMin: 1, idealMax: 2 },
  },
  'Marvel Rivals': {
    TANK: { title: 'Vanguard (Tank)', short: 'Vanguard', idealMin: 2, idealMax: 2 },
    DPS: { title: 'Duelist (DPS)', short: 'Duelist', idealMin: 2, idealMax: 2 },
    SUPPORT: { title: 'Strategist (Support)', short: 'Strategist', idealMin: 2, idealMax: 2 },
  },
};

const ROSTERS: Record<GameTitle, DraftHero[]> = {
  OW2: [
    // Tanks
    { id: 'ow-ball', name: 'Wrecking Ball', role: 'TANK', subRole: 'Dive Tank', abbr: 'WB', accent: '#f59e0b', tags: ['Dive', 'Flank'] },
    { id: 'ow-winston', name: 'Winston', role: 'TANK', subRole: 'Dive Tank', abbr: 'WN', accent: '#38bdf8', tags: ['Dive', 'Shield'] },
    { id: 'ow-dva', name: 'D.Va', role: 'TANK', subRole: 'Mobile Tank', abbr: 'DV', accent: '#f472b6', tags: ['Dive', 'Anti-Dive'] },
    { id: 'ow-rein', name: 'Reinhardt', role: 'TANK', subRole: 'Brawl Tank', abbr: 'RN', accent: '#60a5fa', tags: ['Brawl', 'Rush', 'Shield'] },
    { id: 'ow-sigma', name: 'Sigma', role: 'TANK', subRole: 'Poke Tank', abbr: 'SG', accent: '#2dd4bf', tags: ['Poke', 'Shield'] },
    { id: 'ow-zarya', name: 'Zarya', role: 'TANK', subRole: 'Brawl Tank', abbr: 'ZR', accent: '#e879f9', tags: ['Brawl', 'Anti-Dive'] },
    { id: 'ow-doom', name: 'Doomfist', role: 'TANK', subRole: 'Dive Tank', abbr: 'DF', accent: '#fb923c', tags: ['Dive', 'Brawl'] },
    { id: 'ow-ram', name: 'Ramattra', role: 'TANK', subRole: 'Tempo Tank', abbr: 'RM', accent: '#a78bfa', tags: ['Brawl', 'Poke'] },
    { id: 'ow-jq', name: 'Junker Queen', role: 'TANK', subRole: 'Rush Tank', abbr: 'JQ', accent: '#fb7185', tags: ['Brawl', 'Rush'] },
    { id: 'ow-orisa', name: 'Orisa', role: 'TANK', subRole: 'Anchor Tank', abbr: 'OR', accent: '#4ade80', tags: ['Brawl', 'Anti-Dive'] },
    // DPS
    { id: 'ow-tracer', name: 'Tracer', role: 'DPS', subRole: 'Flex DPS', abbr: 'TR', accent: '#fbbf24', tags: ['Dive', 'Flank'] },
    { id: 'ow-genji', name: 'Genji', role: 'DPS', subRole: 'Flex DPS', abbr: 'GJ', accent: '#4ade80', tags: ['Dive', 'Flank'] },
    { id: 'ow-sojourn', name: 'Sojourn', role: 'DPS', subRole: 'Hitscan', abbr: 'SJ', accent: '#22d3ee', tags: ['Poke', 'Dive'] },
    { id: 'ow-widow', name: 'Widowmaker', role: 'DPS', subRole: 'Sniper', abbr: 'WM', accent: '#c084fc', tags: ['Poke', 'Pick'] },
    { id: 'ow-ashe', name: 'Ashe', role: 'DPS', subRole: 'Hitscan', abbr: 'AS', accent: '#94a3b8', tags: ['Poke', 'Pick'] },
    { id: 'ow-cass', name: 'Cassidy', role: 'DPS', subRole: 'Anti-Flank', abbr: 'CS', accent: '#f87171', tags: ['Brawl', 'Anti-Dive'] },
    { id: 'ow-echo', name: 'Echo', role: 'DPS', subRole: 'Aerial Flex', abbr: 'EC', accent: '#38bdf8', tags: ['Dive', 'Poke'] },
    { id: 'ow-sombra', name: 'Sombra', role: 'DPS', subRole: 'Disruptor', abbr: 'SB', accent: '#a855f7', tags: ['Dive', 'Flank'] },
    { id: 'ow-mei', name: 'Mei', role: 'DPS', subRole: 'Brawl Utility', abbr: 'ME', accent: '#67e8f9', tags: ['Brawl', 'Rush'] },
    { id: 'ow-venture', name: 'Venture', role: 'DPS', subRole: 'Brawl/Dive', abbr: 'VN', accent: '#fb923c', tags: ['Brawl', 'Dive'] },
    { id: 'ow-reaper', name: 'Reaper', role: 'DPS', subRole: 'Close Brawl', abbr: 'RP', accent: '#ef4444', tags: ['Brawl', 'Rush'] },
    { id: 'ow-pharah', name: 'Pharah', role: 'DPS', subRole: 'Projectile', abbr: 'PH', accent: '#3b82f6', tags: ['Poke', 'Dive'] },
    // Supports
    { id: 'ow-ana', name: 'Ana', role: 'SUPPORT', subRole: 'Flex Support', abbr: 'AN', accent: '#38bdf8', tags: ['Dive', 'Poke'] },
    { id: 'ow-kiriko', name: 'Kiriko', role: 'SUPPORT', subRole: 'Flex Support', abbr: 'KR', accent: '#fb7185', tags: ['Dive', 'Rush', 'Sustain'] },
    { id: 'ow-lucio', name: 'Lucio', role: 'SUPPORT', subRole: 'Main Support', abbr: 'LC', accent: '#4ade80', tags: ['Brawl', 'Rush', 'Dive'] },
    { id: 'ow-brig', name: 'Brigitte', role: 'SUPPORT', subRole: 'Main Support', abbr: 'BR', accent: '#fbbf24', tags: ['Anti-Dive', 'Dive'] },
    { id: 'ow-bap', name: 'Baptiste', role: 'SUPPORT', subRole: 'Flex Support', abbr: 'BP', accent: '#22d3ee', tags: ['Brawl', 'Poke', 'Sustain'] },
    { id: 'ow-zen', name: 'Zenyatta', role: 'SUPPORT', subRole: 'Flex Support', abbr: 'ZN', accent: '#fde047', tags: ['Poke', 'Dive'] },
    { id: 'ow-juno', name: 'Juno', role: 'SUPPORT', subRole: 'Speed Support', abbr: 'JN', accent: '#c084fc', tags: ['Rush', 'Dive'] },
    { id: 'ow-illari', name: 'Illari', role: 'SUPPORT', subRole: 'Poke Support', abbr: 'IL', accent: '#f59e0b', tags: ['Poke', 'Pick'] },
    { id: 'ow-mercy', name: 'Mercy', role: 'SUPPORT', subRole: 'Pocket Support', abbr: 'MC', accent: '#fef08a', tags: ['Poke', 'Sustain'] },
    { id: 'ow-moira', name: 'Moira', role: 'SUPPORT', subRole: 'Brawl Support', abbr: 'MR', accent: '#a855f7', tags: ['Brawl', 'Sustain'] },
  ],
  Valorant: [
    // Initiators & Sentinels (Frontline Info / Site Anchor)
    { id: 'val-sova', name: 'Sova', role: 'TANK', subRole: 'Initiator', abbr: 'SV', accent: '#38bdf8', tags: ['Poke', 'Pick'] },
    { id: 'val-breach', name: 'Breach', role: 'TANK', subRole: 'Initiator', abbr: 'BC', accent: '#fb923c', tags: ['Brawl', 'Rush'] },
    { id: 'val-skye', name: 'Skye', role: 'TANK', subRole: 'Initiator', abbr: 'SK', accent: '#4ade80', tags: ['Dive', 'Rush'] },
    { id: 'val-fade', name: 'Fade', role: 'TANK', subRole: 'Initiator', abbr: 'FD', accent: '#818cf8', tags: ['Dive', 'Brawl'] },
    { id: 'val-kayo', name: 'KAY/O', role: 'TANK', subRole: 'Initiator', abbr: 'KO', accent: '#60a5fa', tags: ['Brawl', 'Anti-Dive'] },
    { id: 'val-gekko', name: 'Gekko', role: 'TANK', subRole: 'Initiator', abbr: 'GK', accent: '#a3e635', tags: ['Rush', 'Brawl'] },
    { id: 'val-cypher', name: 'Cypher', role: 'TANK', subRole: 'Sentinel', abbr: 'CY', accent: '#cbd5e1', tags: ['Poke', 'Anti-Dive', 'Anchor'] },
    { id: 'val-killjoy', name: 'Killjoy', role: 'TANK', subRole: 'Sentinel', abbr: 'KJ', accent: '#facc15', tags: ['Poke', 'Anti-Dive', 'Anchor'] },
    { id: 'val-sage', name: 'Sage', role: 'TANK', subRole: 'Sentinel', abbr: 'SG', accent: '#2dd4bf', tags: ['Brawl', 'Sustain', 'Anchor'] },
    { id: 'val-vyse', name: 'Vyse', role: 'TANK', subRole: 'Sentinel', abbr: 'VY', accent: '#c084fc', tags: ['Anti-Dive', 'Anchor'] },
    // Duelists (DPS)
    { id: 'val-jett', name: 'Jett', role: 'DPS', subRole: 'Duelist', abbr: 'JT', accent: '#67e8f9', tags: ['Dive', 'Pick'] },
    { id: 'val-raze', name: 'Raze', role: 'DPS', subRole: 'Duelist', abbr: 'RZ', accent: '#fb923c', tags: ['Dive', 'Brawl', 'Rush'] },
    { id: 'val-neon', name: 'Neon', role: 'DPS', subRole: 'Duelist', abbr: 'NN', accent: '#38bdf8', tags: ['Rush', 'Dive'] },
    { id: 'val-yoru', name: 'Yoru', role: 'DPS', subRole: 'Duelist', abbr: 'YR', accent: '#6366f1', tags: ['Flank', 'Dive'] },
    { id: 'val-iso', name: 'Iso', role: 'DPS', subRole: 'Duelist', abbr: 'IS', accent: '#a855f7', tags: ['Brawl', 'Pick'] },
    { id: 'val-reyna', name: 'Reyna', role: 'DPS', subRole: 'Duelist', abbr: 'RY', accent: '#e879f9', tags: ['Pick', 'Flank'] },
    { id: 'val-phoenix', name: 'Phoenix', role: 'DPS', subRole: 'Duelist', abbr: 'PX', accent: '#f97316', tags: ['Brawl', 'Rush'] },
    { id: 'val-chamber', name: 'Chamber', role: 'DPS', subRole: 'Flex Op', abbr: 'CH', accent: '#fbbf24', tags: ['Poke', 'Pick'] },
    // Controllers (Support-Controller)
    { id: 'val-omen', name: 'Omen', role: 'SUPPORT', subRole: 'Controller', abbr: 'OM', accent: '#818cf8', tags: ['Controller', 'Dive', 'Flank'] },
    { id: 'val-viper', name: 'Viper', role: 'SUPPORT', subRole: 'Controller', abbr: 'VP', accent: '#22c55e', tags: ['Controller', 'Poke', 'Anchor'] },
    { id: 'val-brim', name: 'Brimstone', role: 'SUPPORT', subRole: 'Controller', abbr: 'BM', accent: '#fb923c', tags: ['Controller', 'Rush', 'Brawl'] },
    { id: 'val-astra', name: 'Astra', role: 'SUPPORT', subRole: 'Controller', abbr: 'AT', accent: '#c084fc', tags: ['Controller', 'Poke', 'Anti-Dive'] },
    { id: 'val-clove', name: 'Clove', role: 'SUPPORT', subRole: 'Controller', abbr: 'CL', accent: '#f472b6', tags: ['Controller', 'Brawl', 'Rush'] },
    { id: 'val-harbor', name: 'Harbor', role: 'SUPPORT', subRole: 'Controller', abbr: 'HB', accent: '#06b6d4', tags: ['Controller', 'Rush', 'Brawl'] },
  ],
  'Marvel Rivals': [
    // Vanguards (Tank)
    { id: 'mr-venom', name: 'Venom', role: 'TANK', subRole: 'Dive Vanguard', abbr: 'VN', accent: '#6366f1', tags: ['Dive', 'Flank'] },
    { id: 'mr-magneto', name: 'Magneto', role: 'TANK', subRole: 'Shield Vanguard', abbr: 'MG', accent: '#f43f5e', tags: ['Poke', 'Shield'] },
    { id: 'mr-strange', name: 'Doctor Strange', role: 'TANK', subRole: 'Shield Vanguard', abbr: 'DS', accent: '#fbbf24', tags: ['Brawl', 'Poke', 'Shield'] },
    { id: 'mr-hulk', name: 'Hulk', role: 'TANK', subRole: 'Dive Vanguard', abbr: 'HK', accent: '#22c55e', tags: ['Dive', 'Brawl'] },
    { id: 'mr-groot', name: 'Groot', role: 'TANK', subRole: 'Control Vanguard', abbr: 'GR', accent: '#a3e635', tags: ['Brawl', 'Anti-Dive'] },
    { id: 'mr-cap', name: 'Captain America', role: 'TANK', subRole: 'Rush Vanguard', abbr: 'CA', accent: '#3b82f6', tags: ['Dive', 'Rush'] },
    { id: 'mr-thor', name: 'Thor', role: 'TANK', subRole: 'Brawl Vanguard', abbr: 'TH', accent: '#38bdf8', tags: ['Brawl', 'Dive'] },
    { id: 'mr-peni', name: 'Peni Parker', role: 'TANK', subRole: 'Anchor Vanguard', abbr: 'PP', accent: '#fb7185', tags: ['Poke', 'Anti-Dive'] },
    { id: 'mr-thing', name: 'The Thing', role: 'TANK', subRole: 'Brawl Vanguard', abbr: 'TT', accent: '#f97316', tags: ['Brawl', 'Anti-Dive'] },
    // Duelists (DPS)
    { id: 'mr-spidey', name: 'Spider-Man', role: 'DPS', subRole: 'Dive Duelist', abbr: 'SM', accent: '#ef4444', tags: ['Dive', 'Flank'] },
    { id: 'mr-psylocke', name: 'Psylocke', role: 'DPS', subRole: 'Flank Duelist', abbr: 'PS', accent: '#c084fc', tags: ['Dive', 'Flank'] },
    { id: 'mr-hela', name: 'Hela', role: 'DPS', subRole: 'Hitscan Poke', abbr: 'HL', accent: '#10b981', tags: ['Poke', 'Pick'] },
    { id: 'mr-magik', name: 'Magik', role: 'DPS', subRole: 'Brawl/Dive', abbr: 'MK', accent: '#facc15', tags: ['Brawl', 'Dive'] },
    { id: 'mr-starlord', name: 'Star-Lord', role: 'DPS', subRole: 'Flex Duelist', abbr: 'SL', accent: '#fb923c', tags: ['Dive', 'Poke'] },
    { id: 'mr-punisher', name: 'Punisher', role: 'DPS', subRole: 'Hitscan', abbr: 'PN', accent: '#94a3b8', tags: ['Poke', 'Brawl'] },
    { id: 'mr-bp', name: 'Black Panther', role: 'DPS', subRole: 'Dive Duelist', abbr: 'BP', accent: '#a855f7', tags: ['Dive', 'Flank'] },
    { id: 'mr-bucky', name: 'Winter Soldier', role: 'DPS', subRole: 'Brawl Duelist', abbr: 'WS', accent: '#64748b', tags: ['Brawl', 'Anti-Dive'] },
    { id: 'mr-namor', name: 'Namor', role: 'DPS', subRole: 'Anti-Dive', abbr: 'NM', accent: '#06b6d4', tags: ['Poke', 'Anti-Dive'] },
    { id: 'mr-hawkeye', name: 'Hawkeye', role: 'DPS', subRole: 'Sniper', abbr: 'HE', accent: '#818cf8', tags: ['Poke', 'Pick'] },
    { id: 'mr-storm', name: 'Storm', role: 'DPS', subRole: 'Aura Flex', abbr: 'ST', accent: '#e2e8f0', tags: ['Rush', 'Brawl'] },
    { id: 'mr-ironman', name: 'Iron Man', role: 'DPS', subRole: 'Aerial Poke', abbr: 'IM', accent: '#f59e0b', tags: ['Poke', 'Pick'] },
    // Strategists (Support)
    { id: 'mr-luna', name: 'Luna Snow', role: 'SUPPORT', subRole: 'Main Strategist', abbr: 'LS', accent: '#38bdf8', tags: ['Sustain', 'Dive', 'Poke'] },
    { id: 'mr-mantis', name: 'Mantis', role: 'SUPPORT', subRole: 'Tempo Strategist', abbr: 'MN', accent: '#4ade80', tags: ['Dive', 'Rush', 'Poke'] },
    { id: 'mr-cloak', name: 'Cloak & Dagger', role: 'SUPPORT', subRole: 'Flex Strategist', abbr: 'CD', accent: '#c084fc', tags: ['Brawl', 'Sustain'] },
    { id: 'mr-invis', name: 'Invisible Woman', role: 'SUPPORT', subRole: 'Shield Strategist', abbr: 'IW', accent: '#67e8f9', tags: ['Brawl', 'Shield', 'Sustain'] },
    { id: 'mr-rocket', name: 'Rocket Raccoon', role: 'SUPPORT', subRole: 'Utility Strategist', abbr: 'RR', accent: '#fb923c', tags: ['Poke', 'Sustain'] },
    { id: 'mr-adam', name: 'Adam Warlock', role: 'SUPPORT', subRole: 'Anti-Dive Strategist', abbr: 'AW', accent: '#fbbf24', tags: ['Poke', 'Anti-Dive'] },
    { id: 'mr-loki', name: 'Loki', role: 'SUPPORT', subRole: 'Flex Strategist', abbr: 'LK', accent: '#22c55e', tags: ['Brawl', 'Anti-Dive'] },
    { id: 'mr-jeff', name: 'Jeff the Land Shark', role: 'SUPPORT', subRole: 'Mobile Strategist', abbr: 'JF', accent: '#60a5fa', tags: ['Rush', 'Sustain'] },
  ],
};

function buildDraftSequence(game: GameTitle): DraftStep[] {
  const base5v5: DraftStep[] = [
    { team: 'A', action: 'BAN', label: 'Ban 1 (Team A)' },
    { team: 'B', action: 'BAN', label: 'Ban 1 (Team B)' },
    { team: 'A', action: 'PICK', label: 'Pick 1 (Team A)' },
    { team: 'B', action: 'PICK', label: 'Pick 1 (Team B)' },
    { team: 'B', action: 'PICK', label: 'Pick 2 (Team B)' },
    { team: 'A', action: 'PICK', label: 'Pick 2 (Team A)' },
    { team: 'B', action: 'BAN', label: 'Ban 2 (Team B)' },
    { team: 'A', action: 'BAN', label: 'Ban 2 (Team A)' },
    { team: 'B', action: 'PICK', label: 'Pick 3 (Team B)' },
    { team: 'A', action: 'PICK', label: 'Pick 3 (Team A)' },
    { team: 'A', action: 'PICK', label: 'Pick 4 (Team A)' },
    { team: 'B', action: 'PICK', label: 'Pick 4 (Team B)' },
    { team: 'B', action: 'PICK', label: 'Pick 5 (Team B)' },
    { team: 'A', action: 'PICK', label: 'Pick 5 (Team A)' },
  ];

  if (game === 'Marvel Rivals') {
    return [
      ...base5v5,
      { team: 'A', action: 'PICK', label: 'Pick 6 (Team A)' },
      { team: 'B', action: 'PICK', label: 'Pick 6 (Team B)' },
    ];
  }
  return base5v5;
}

function analyzeTeamComp(
  game: GameTitle,
  picks: DraftHero[],
  expectedSize: number
): { synergies: Array<{ tag: string; tone: string }>; warnings: string[]; balanced: boolean } {
  const counts: Record<DraftRoleKey, number> = { TANK: 0, DPS: 0, SUPPORT: 0 };
  const tagCounts = new Map<string, number>();

  for (const h of picks) {
    counts[h.role] += 1;
    for (const t of h.tags) {
      tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
    }
  }

  const synergies: Array<{ tag: string; tone: string }> = [];
  if ((tagCounts.get('Dive') ?? 0) >= 3) {
    synergies.push({ tag: 'Dive', tone: 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300' });
  }
  if ((tagCounts.get('Brawl') ?? 0) >= 3) {
    synergies.push({ tag: 'Brawl', tone: 'border-rose-500/40 bg-rose-500/15 text-rose-300' });
  }
  if ((tagCounts.get('Poke') ?? 0) >= 3) {
    synergies.push({ tag: 'Poke', tone: 'border-amber-500/40 bg-amber-500/15 text-amber-300' });
  }
  if (game === 'Valorant' && (tagCounts.get('Controller') ?? 0) >= 2) {
    synergies.push({ tag: 'Double Controller', tone: 'border-purple-500/40 bg-purple-500/15 text-purple-300' });
  }
  if ((tagCounts.get('Rush') ?? 0) >= 2) {
    synergies.push({ tag: 'Rush / Tempo', tone: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300' });
  }
  if ((tagCounts.get('Anti-Dive') ?? 0) >= 2) {
    synergies.push({ tag: 'Anti-Dive', tone: 'border-indigo-500/40 bg-indigo-500/15 text-indigo-300' });
  }
  if ((tagCounts.get('Shield') ?? 0) >= 2) {
    synergies.push({ tag: 'Double Shield', tone: 'border-sky-500/40 bg-sky-500/15 text-sky-300' });
  }
  if ((tagCounts.get('Pick') ?? 0) >= 2) {
    synergies.push({ tag: 'Pick / Sniper', tone: 'border-fuchsia-500/40 bg-fuchsia-500/15 text-fuchsia-300' });
  }
  if ((tagCounts.get('Sustain') ?? 0) >= 2 && counts.SUPPORT >= 2) {
    synergies.push({ tag: 'High Sustain', tone: 'border-teal-500/40 bg-teal-500/15 text-teal-300' });
  }

  const warnings: string[] = [];
  const meta = ROLE_META_BY_GAME[game];
  const remainingSlots = Math.max(0, expectedSize - picks.length);

  if (picks.length > 0) {
    if (counts.TANK > meta.TANK.idealMax) {
      warnings.push(
        game === 'OW2'
          ? `Over-indexed on Tank (${counts.TANK}/1) — 5v5 Open Queue risk`
          : `Heavy ${meta.TANK.short} stack (${counts.TANK}) — low fragging power`
      );
    }
    if (counts.DPS > meta.DPS.idealMax) {
      warnings.push(`Too many ${meta.DPS.short} (${counts.DPS}) — fragile frontline/utility`);
    }
    if (counts.SUPPORT > meta.SUPPORT.idealMax) {
      warnings.push(
        game === 'Valorant'
          ? `Triple Controller (${counts.SUPPORT}) — missing flash/info`
          : `Heavy ${meta.SUPPORT.short} (${counts.SUPPORT}) — reduced burst damage`
      );
    }

    // Check if remaining slots can no longer satisfy minimum requirements
    const minNeeded =
      Math.max(0, meta.TANK.idealMin - counts.TANK) +
      Math.max(0, meta.DPS.idealMin - counts.DPS) +
      Math.max(0, meta.SUPPORT.idealMin - counts.SUPPORT);

    if (minNeeded > remainingSlots) {
      if (counts.TANK < meta.TANK.idealMin) warnings.push(`Missing ${meta.TANK.short} (need ${meta.TANK.idealMin})`);
      if (counts.SUPPORT < meta.SUPPORT.idealMin) warnings.push(`Missing ${meta.SUPPORT.short} (need ${meta.SUPPORT.idealMin})`);
      if (counts.DPS < meta.DPS.idealMin) warnings.push(`Missing ${meta.DPS.short} (need ${meta.DPS.idealMin})`);
    }
  }

  const balanced =
    picks.length === expectedSize &&
    warnings.length === 0 &&
    counts.TANK >= meta.TANK.idealMin &&
    counts.DPS >= meta.DPS.idealMin &&
    counts.SUPPORT >= meta.SUPPORT.idealMin;

  return { synergies, warnings, balanced };
}

export const DraftSimulator: React.FC<Props> = ({ activeGame, onSelectGame, onNotify }) => {
  const [game, setGame] = useState<GameTitle>(activeGame);
  const [teamAName, setTeamAName] = useState('Chennai Dive Syndicate');
  const [teamBName, setTeamBName] = useState('Bengaluru Apex Five');
  const [history, setHistory] = useState<DraftActionLog[]>([]);
  const [roleFilter, setRoleFilter] = useState<'ALL' | DraftRoleKey>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [turnDuration, setTurnDuration] = useState(30);
  const [secondsLeft, setSecondsLeft] = useState(30);
  const [timerRunning, setTimerRunning] = useState(true);
  const [autoLockOnZero, setAutoLockOnZero] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);

  // Sync if user clicks top navbar game switcher
  useEffect(() => {
    if (activeGame !== game) {
      setGame(activeGame);
      setHistory([]);
      setSecondsLeft(turnDuration);
      setRoleFilter('ALL');
      setSearchQuery('');
    }
  }, [activeGame]);

  const sequence = useMemo(() => buildDraftSequence(game), [game]);
  const roster = ROSTERS[game];
  const roleMeta = ROLE_META_BY_GAME[game];
  const teamSize = game === 'Marvel Rivals' ? 6 : 5;

  const isComplete = history.length >= sequence.length;
  const currentStep: DraftStep | null = isComplete ? null : sequence[history.length];

  const bannedIds = useMemo(
    () => new Set(history.filter((h) => h.action === 'BAN').map((h) => h.hero.id)),
    [history]
  );
  const teamAPickIds = useMemo(
    () => new Set(history.filter((h) => h.action === 'PICK' && h.team === 'A').map((h) => h.hero.id)),
    [history]
  );
  const teamBPickIds = useMemo(
    () => new Set(history.filter((h) => h.action === 'PICK' && h.team === 'B').map((h) => h.hero.id)),
    [history]
  );

  const teamABans = history.filter((h) => h.action === 'BAN' && h.team === 'A').map((h) => h.hero);
  const teamBBans = history.filter((h) => h.action === 'BAN' && h.team === 'B').map((h) => h.hero);
  const teamAPicks = history.filter((h) => h.action === 'PICK' && h.team === 'A').map((h) => h.hero);
  const teamBPicks = history.filter((h) => h.action === 'PICK' && h.team === 'B').map((h) => h.hero);

  const analysisA = useMemo(() => analyzeTeamComp(game, teamAPicks, teamSize), [game, teamAPicks, teamSize]);
  const analysisB = useMemo(() => analyzeTeamComp(game, teamBPicks, teamSize), [game, teamBPicks, teamSize]);

  const isHeroLockedOut = (heroId: string): boolean => {
    if (bannedIds.has(heroId)) return true;
    // Pro tournament non-mirror draft: once picked by either side, locked out
    if (teamAPickIds.has(heroId) || teamBPickIds.has(heroId)) return true;
    return false;
  };

  const commitHero = (hero: DraftHero) => {
    if (isComplete || !currentStep) return;
    if (isHeroLockedOut(hero.id)) return;

    const entry: DraftActionLog = {
      stepIndex: history.length,
      team: currentStep.team,
      action: currentStep.action,
      hero,
    };
    setHistory((prev) => [...prev, entry]);
    setSecondsLeft(turnDuration);

    if (history.length + 1 >= sequence.length) {
      onNotify(`Pro Draft Complete for ${game}! Both rosters locked — ready to export summary.`, 'success');
    }
  };

  // Countdown timer effect
  useEffect(() => {
    if (!timerRunning || isComplete) return;
    const id = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [timerRunning, isComplete, history.length]);

  // Optional auto-lock when countdown reaches 0
  useEffect(() => {
    if (secondsLeft === 0 && autoLockOnZero && !isComplete && currentStep) {
      const available = roster.filter((h) => !isHeroLockedOut(h.id));
      if (available.length > 0) {
        const pick = available[Math.floor(Math.random() * available.length)];
        commitHero(pick);
        onNotify(`Shot clock expired — auto-${currentStep.action.toLowerCase()}ed ${pick.name} for Team ${currentStep.team}.`, 'info');
      }
    }
  }, [secondsLeft, autoLockOnZero, isComplete]);

  const handleSwitchGame = (nextGame: GameTitle) => {
    setGame(nextGame);
    onSelectGame?.(nextGame);
    setHistory([]);
    setSecondsLeft(turnDuration);
    setRoleFilter('ALL');
    setSearchQuery('');
  };

  const handleUndo = () => {
    if (history.length === 0) return;
    setHistory((prev) => prev.slice(0, -1));
    setSecondsLeft(turnDuration);
  };

  const handleReset = () => {
    setHistory([]);
    setSecondsLeft(turnDuration);
    onNotify(`Draft reset for ${game}.`, 'info');
  };

  const handleAutoFill = () => {
    if (isComplete) return;
    const nextHistory = [...history];
    const used = new Set(nextHistory.map((h) => h.hero.id));

    for (let idx = nextHistory.length; idx < sequence.length; idx++) {
      const step = sequence[idx];
      const available = roster.filter((h) => !used.has(h.id));
      if (available.length === 0) break;

      let chosen: DraftHero;
      if (step.action === 'BAN') {
        chosen = available[Math.floor(Math.random() * Math.min(6, available.length))];
      } else {
        // Role-smart auto pick so comp balances cleanly
        const currentTeamPicks = nextHistory.filter((x) => x.action === 'PICK' && x.team === step.team).map((x) => x.hero);
        const counts: Record<DraftRoleKey, number> = { TANK: 0, DPS: 0, SUPPORT: 0 };
        currentTeamPicks.forEach((p) => {
          counts[p.role] += 1;
        });

        const preferredRoles: DraftRoleKey[] = [];
        if (counts.TANK < roleMeta.TANK.idealMin) preferredRoles.push('TANK');
        if (counts.SUPPORT < roleMeta.SUPPORT.idealMin) preferredRoles.push('SUPPORT');
        if (counts.DPS < roleMeta.DPS.idealMin) preferredRoles.push('DPS');
        if (preferredRoles.length === 0) {
          if (counts.TANK < roleMeta.TANK.idealMax) preferredRoles.push('TANK');
          if (counts.DPS < roleMeta.DPS.idealMax) preferredRoles.push('DPS');
          if (counts.SUPPORT < roleMeta.SUPPORT.idealMax) preferredRoles.push('SUPPORT');
        }

        const pool = available.filter((h) => preferredRoles.includes(h.role));
        const candidates = pool.length > 0 ? pool : available;
        chosen = candidates[Math.floor(Math.random() * candidates.length)];
      }

      used.add(chosen.id);
      nextHistory.push({ stepIndex: idx, team: step.team, action: step.action, hero: chosen });
    }

    setHistory(nextHistory);
    setSecondsLeft(turnDuration);
    onNotify(`Smart Role-Balanced Auto-Draft completed for ${game}!`, 'success');
  };

  const buildSummaryText = () => {
    const synA = analysisA.synergies.map((s) => s.tag).join(', ') || 'Hybrid';
    const synB = analysisB.synergies.map((s) => s.tag).join(', ') || 'Hybrid';
    return [
      `============================================================`,
      `MERIT.GG INDIA — PRO HERO / AGENT DRAFT SUMMARY`,
      `Title: ${game} (${teamSize}v${teamSize}) | Generated: ${new Date().toISOString()}`,
      `============================================================`,
      ``,
      `[TEAM A] ${teamAName}`,
      `  Bans: ${teamABans.map((h) => h.name).join(', ') || 'None'}`,
      `  Picks: ${teamAPicks.map((h) => `${h.name} (${roleMeta[h.role].short})`).join(', ') || 'None'}`,
      `  Synergy Tags: ${synA}`,
      `  Balance Audit: ${analysisA.warnings.length === 0 ? 'Balanced Meta Roster' : analysisA.warnings.join(' | ')}`,
      ``,
      `[TEAM B] ${teamBName}`,
      `  Bans: ${teamBBans.map((h) => h.name).join(', ') || 'None'}`,
      `  Picks: ${teamBPicks.map((h) => `${h.name} (${roleMeta[h.role].short})`).join(', ') || 'None'}`,
      `  Synergy Tags: ${synB}`,
      `  Balance Audit: ${analysisB.warnings.length === 0 ? 'Balanced Meta Roster' : analysisB.warnings.join(' | ')}`,
      ``,
      `--- FULL DRAFT ORDER (${history.length}/${sequence.length}) ---`,
      ...history.map(
        (item, idx) =>
          `${String(idx + 1).padStart(2, '0')}. [${item.team === 'A' ? teamAName : teamBName}] ${item.action} -> ${item.hero.name} (${item.hero.subRole})`
      ),
    ].join('\n');
  };

  const handleExportSummary = () => {
    const content = buildSummaryText();
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const slug = game.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    a.href = url;
    a.download = `merit-gg-draft-${slug}-${Date.now()}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify(`Exported ${game} Pro Draft Summary (.txt)!`, 'success');
  };

  const handleCopyDiscord = async () => {
    try {
      await navigator.clipboard.writeText('```\n' + buildSummaryText() + '\n```');
      setCopiedSummary(true);
      onNotify('Copied Discord-formatted Draft Summary to clipboard!', 'success');
      setTimeout(() => setCopiedSummary(false), 2000);
    } catch {
      onNotify('Clipboard unavailable — click Export Draft Summary to download.', 'info');
    }
  };

  const filteredRoster = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return roster.filter((h) => {
      if (roleFilter !== 'ALL' && h.role !== roleFilter) return false;
      if (q && !h.name.toLowerCase().includes(q) && !h.subRole.toLowerCase().includes(q) && !h.tags.some((t) => t.toLowerCase().includes(q))) {
        return false;
      }
      return true;
    });
  }, [roster, roleFilter, searchQuery]);

  const roleGroups: DraftRoleKey[] = ['TANK', 'DPS', 'SUPPORT'];

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-2xl font-bold text-white">
            <Swords className="h-6 w-6 text-amber-400" />
            Pro Hero / Agent Ban-Pick Draft Simulator
          </h2>
          <p className="text-xs text-slate-400">
            Authentic alternating pro ban/pick simulator for{' '}
            <span className="font-semibold text-amber-300">Overwatch 2</span>,{' '}
            <span className="font-semibold text-cyan-300">Valorant</span> &amp;{' '}
            <span className="font-semibold text-emerald-300">Marvel Rivals</span> with shot clock, live synergy tags &amp; role balance audit.
          </p>
        </div>

        {/* Game Switcher & Quick Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-700 bg-slate-900 p-1">
            {(['OW2', 'Valorant', 'Marvel Rivals'] as GameTitle[]).map((g) => (
              <button
                key={g}
                onClick={() => handleSwitchGame(g)}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  game === g ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'
                }`}
              >
                {g}
              </button>
            ))}
          </div>

          <button
            onClick={handleUndo}
            disabled={history.length === 0}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-slate-500 disabled:opacity-40"
          >
            <Undo2 className="h-3.5 w-3.5" />
            Undo
          </button>
          <button
            onClick={handleReset}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-rose-400"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
          <button
            onClick={handleAutoFill}
            disabled={isComplete}
            className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-40"
          >
            <Zap className="h-3.5 w-3.5" />
            Auto-Fill
          </button>
          <button
            onClick={handleCopyDiscord}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-cyan-400"
          >
            {copiedSummary ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            Copy
          </button>
          <button
            onClick={handleExportSummary}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 shadow-lg shadow-emerald-500/20 hover:bg-emerald-400"
          >
            <Download className="h-3.5 w-3.5" />
            Export Draft Summary
          </button>
        </div>
      </div>

      {/* Broadcast Active Turn Banner + Shot Clock */}
      <div className="merit-card rounded-2xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          {/* Team A Name Input */}
          <div className="flex items-center gap-2">
            <span className="h-3 w-3 rounded-full bg-cyan-400 shadow-sm shadow-cyan-400" />
            <input
              value={teamAName}
              onChange={(e) => setTeamAName(e.target.value)}
              className="w-44 rounded-lg border border-cyan-500/30 bg-slate-950/90 px-2.5 py-1.5 text-xs font-bold text-cyan-200 focus:border-cyan-400 focus:outline-none sm:w-52"
              aria-label="Team A Name"
            />
          </div>

          {/* Center Active Step Status + Shot Clock */}
          <div className="flex flex-wrap items-center justify-center gap-3">
            {isComplete ? (
              <div className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/50 bg-emerald-500/15 px-4 py-2 text-sm font-bold text-emerald-300">
                <CheckCircle2 className="h-5 w-5" />
                Draft Complete ({sequence.length}/{sequence.length}) — Rosters Locked!
              </div>
            ) : currentStep ? (
              <>
                <div
                  className={`rounded-xl border px-4 py-1.5 text-center ${
                    currentStep.action === 'BAN'
                      ? 'border-rose-500/50 bg-rose-500/15 text-rose-200'
                      : currentStep.team === 'A'
                      ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                      : 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                  }`}
                >
                  <div className="font-mono-num text-[10px] font-bold uppercase tracking-wider opacity-80">
                    STEP {history.length + 1} / {sequence.length} · {currentStep.label}
                  </div>
                  <div className="text-sm font-bold">
                    {currentStep.team === 'A' ? teamAName : teamBName} → {currentStep.action} HERO
                  </div>
                </div>

                {/* Countdown Timer Controls */}
                <div className="flex items-center gap-2">
                  <div
                    className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 font-mono-num text-base font-bold transition ${
                      secondsLeft <= 10
                        ? 'animate-pulse border-rose-500/60 bg-rose-500/20 text-rose-300'
                        : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                    }`}
                  >
                    <Timer className="h-4 w-4" />
                    00:{String(secondsLeft).padStart(2, '0')}
                  </div>
                  <button
                    onClick={() => setTimerRunning((r) => !r)}
                    title={timerRunning ? 'Pause Shot Clock' : 'Resume Shot Clock'}
                    className="rounded-lg border border-slate-700 bg-slate-900 p-2 text-slate-300 hover:border-amber-400 hover:text-white"
                  >
                    {timerRunning ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                  </button>
                  <select
                    value={turnDuration}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setTurnDuration(v);
                      setSecondsLeft(v);
                    }}
                    className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 font-mono-num text-xs text-slate-300"
                    title="Seconds per draft turn"
                  >
                    <option value={20}>20s</option>
                    <option value={30}>30s</option>
                    <option value={45}>45s</option>
                    <option value={60}>60s</option>
                  </select>
                  <label className="hidden items-center gap-1.5 text-[11px] text-slate-400 xl:inline-flex">
                    <input
                      type="checkbox"
                      checked={autoLockOnZero}
                      onChange={(e) => setAutoLockOnZero(e.target.checked)}
                      className="h-3.5 w-3.5 accent-amber-400"
                    />
                    Auto-lock 0s
                  </label>
                </div>
              </>
            ) : null}
          </div>

          {/* Team B Name Input */}
          <div className="flex items-center gap-2">
            <input
              value={teamBName}
              onChange={(e) => setTeamBName(e.target.value)}
              className="w-44 rounded-lg border border-rose-500/30 bg-slate-950/90 px-2.5 py-1.5 text-right text-xs font-bold text-rose-200 focus:border-rose-400 focus:outline-none sm:w-52"
              aria-label="Team B Name"
            />
            <span className="h-3 w-3 rounded-full bg-rose-400 shadow-sm shadow-rose-400" />
          </div>
        </div>

        {/* Visual Draft Sequence Progress Bar */}
        <div className="mt-3.5 flex gap-1 overflow-x-auto pb-1">
          {sequence.map((step, idx) => {
            const done = idx < history.length;
            const current = idx === history.length;
            return (
              <div
                key={idx}
                title={`${step.label}${done ? `: ${history[idx].hero.name}` : ''}`}
                className={`flex min-w-[44px] flex-1 flex-col items-center rounded-md border px-1.5 py-1 text-[9px] font-bold transition ${
                  current
                    ? 'border-amber-400 bg-amber-500/25 text-amber-200 ring-1 ring-amber-400/50'
                    : done
                    ? step.action === 'BAN'
                      ? 'border-rose-900/70 bg-rose-950/40 text-rose-300'
                      : step.team === 'A'
                      ? 'border-cyan-800/70 bg-cyan-950/40 text-cyan-300'
                      : 'border-rose-800/70 bg-rose-950/35 text-rose-200'
                    : 'border-slate-800 bg-slate-950/60 text-slate-500'
                }`}
              >
                <span className="font-mono-num">
                  {step.team}·{step.action === 'BAN' ? 'B' : 'P'}
                </span>
                <span className="max-w-[56px] truncate text-[8px] font-normal opacity-80">
                  {done ? history[idx].hero.abbr : idx + 1}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Main 3-Column Draft Stage: Team A | Hero Pool | Team B */}
      <div className="grid gap-4 xl:grid-cols-12">
        {/* TEAM A COLUMN */}
        <TeamDraftBoard
          side="A"
          name={teamAName}
          bans={teamABans}
          picks={teamAPicks}
          teamSize={teamSize}
          roleMeta={roleMeta}
          analysis={analysisA}
          isTurn={!isComplete && currentStep?.team === 'A'}
          currentAction={currentStep?.action ?? null}
        />

        {/* CENTER HERO / AGENT SELECTION POOL */}
        <div className="merit-card flex flex-col rounded-2xl p-4 xl:col-span-6">
          {/* Role Tabs + Search */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <div className="flex flex-wrap gap-1">
              <button
                onClick={() => setRoleFilter('ALL')}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                  roleFilter === 'ALL'
                    ? 'bg-amber-500 text-slate-950'
                    : 'border border-slate-700 bg-slate-900 text-slate-300 hover:text-white'
                }`}
              >
                All ({roster.length})
              </button>
              {roleGroups.map((rk) => (
                <button
                  key={rk}
                  onClick={() => setRoleFilter(rk)}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                    roleFilter === rk
                      ? 'bg-cyan-500 text-slate-950'
                      : 'border border-slate-700 bg-slate-900 text-slate-300 hover:text-white'
                  }`}
                >
                  {rk === 'TANK' && <Shield className="h-3 w-3" />}
                  {rk === 'DPS' && <Crosshair className="h-3 w-3" />}
                  {rk === 'SUPPORT' && <HeartPulse className="h-3 w-3" />}
                  {roleMeta[rk].short}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter hero or tag (Dive, Poke...)"
                className="w-48 rounded-lg border border-slate-700 bg-slate-950 py-1.5 pl-8 pr-2.5 text-xs text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
              />
            </div>
          </div>

          {/* Grouped Roster Grid */}
          <div className="mt-3 max-h-[540px] space-y-4 overflow-y-auto pr-1">
            {roleGroups
              .filter((rk) => roleFilter === 'ALL' || roleFilter === rk)
              .map((rk) => {
                const heroesInRole = filteredRoster.filter((h) => h.role === rk);
                if (heroesInRole.length === 0) return null;
                return (
                  <div key={rk}>
                    <div className="mb-2 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      <span className="flex items-center gap-1.5">
                        {rk === 'TANK' && <Shield className="h-3.5 w-3.5 text-sky-400" />}
                        {rk === 'DPS' && <Crosshair className="h-3.5 w-3.5 text-rose-400" />}
                        {rk === 'SUPPORT' && <HeartPulse className="h-3.5 w-3.5 text-emerald-400" />}
                        {roleMeta[rk].title}
                      </span>
                      <span className="font-mono-num text-[10px] text-slate-500">
                        {heroesInRole.filter((h) => !isHeroLockedOut(h.id)).length} available
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {heroesInRole.map((hero) => {
                        const isBanned = bannedIds.has(hero.id);
                        const pickedA = teamAPickIds.has(hero.id);
                        const pickedB = teamBPickIds.has(hero.id);
                        const locked = isBanned || pickedA || pickedB;

                        return (
                          <button
                            key={hero.id}
                            disabled={locked || isComplete}
                            onClick={() => commitHero(hero)}
                            className={`group relative flex items-center gap-2.5 rounded-xl border p-2.5 text-left transition ${
                              isBanned
                                ? 'cursor-not-allowed border-rose-900/60 bg-slate-950/80 opacity-45'
                                : pickedA
                                ? 'cursor-not-allowed border-cyan-500/50 bg-cyan-950/30 opacity-65'
                                : pickedB
                                ? 'cursor-not-allowed border-rose-500/50 bg-rose-950/30 opacity-65'
                                : currentStep?.action === 'BAN'
                                ? 'border-slate-800 bg-slate-900/90 hover:-translate-y-0.5 hover:border-rose-400 hover:bg-rose-950/20'
                                : 'border-slate-800 bg-slate-900/90 hover:-translate-y-0.5 hover:border-amber-400 hover:bg-slate-800/80'
                            }`}
                          >
                            {/* Crisp Monogram Crest */}
                            <div
                              className="font-mono-num flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border text-xs font-extrabold"
                              style={{
                                borderColor: locked ? '#334155' : `${hero.accent}66`,
                                backgroundColor: locked ? '#0f172a' : `${hero.accent}22`,
                                color: locked ? '#64748b' : hero.accent,
                              }}
                            >
                              {hero.abbr}
                            </div>

                            <div className="min-w-0 flex-1">
                              <div className={`truncate text-xs font-bold ${isBanned ? 'text-slate-500 line-through' : 'text-white'}`}>
                                {hero.name}
                              </div>
                              <div className="truncate text-[10px] text-slate-400">{hero.subRole}</div>
                              <div className="mt-1 flex flex-wrap gap-1">
                                {hero.tags.slice(0, 2).map((tag) => (
                                  <span
                                    key={tag}
                                    className="rounded bg-slate-950/90 px-1 py-0.2 text-[9px] text-slate-400"
                                  >
                                    {tag}
                                  </span>
                                ))}
                              </div>
                            </div>

                            {isBanned && (
                              <span className="absolute right-1.5 top-1.5 rounded bg-rose-500/25 px-1 py-0.5 text-[8px] font-bold text-rose-300">
                                BAN
                              </span>
                            )}
                            {pickedA && (
                              <span className="absolute right-1.5 top-1.5 rounded bg-cyan-500/25 px-1 py-0.5 text-[8px] font-bold text-cyan-300">
                                A
                              </span>
                            )}
                            {pickedB && (
                              <span className="absolute right-1.5 top-1.5 rounded bg-rose-500/25 px-1 py-0.5 text-[8px] font-bold text-rose-300">
                                B
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
          </div>
        </div>

        {/* TEAM B COLUMN */}
        <TeamDraftBoard
          side="B"
          name={teamBName}
          bans={teamBBans}
          picks={teamBPicks}
          teamSize={teamSize}
          roleMeta={roleMeta}
          analysis={analysisB}
          isTurn={!isComplete && currentStep?.team === 'B'}
          currentAction={currentStep?.action ?? null}
        />
      </div>
    </div>
  );
};

const TeamDraftBoard: React.FC<{
  side: 'A' | 'B';
  name: string;
  bans: DraftHero[];
  picks: DraftHero[];
  teamSize: number;
  roleMeta: Record<DraftRoleKey, { title: string; short: string; idealMin: number; idealMax: number }>;
  analysis: { synergies: Array<{ tag: string; tone: string }>; warnings: string[]; balanced: boolean };
  isTurn: boolean;
  currentAction: 'BAN' | 'PICK' | null;
}> = ({ side, name, bans, picks, teamSize, roleMeta, analysis, isTurn, currentAction }) => {
  const isBlue = side === 'A';
  const slots = Array.from({ length: teamSize }, (_, i) => picks[i] ?? null);

  return (
    <div
      className={`merit-card flex flex-col justify-between rounded-2xl p-4 xl:col-span-3 ${
        isTurn
          ? isBlue
            ? 'ring-2 ring-cyan-400/70'
            : 'ring-2 ring-rose-400/70'
          : ''
      }`}
    >
      <div className="space-y-4">
        {/* Team Header */}
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <div className={`text-[10px] font-bold uppercase tracking-wider ${isBlue ? 'text-cyan-400' : 'text-rose-400'}`}>
              TEAM {side} {isBlue ? '(BLUE / FIRST BAN)' : '(RED / COUNTER)'}
            </div>
            <h3 className="text-base font-bold text-white">{name}</h3>
          </div>
          {isTurn && currentAction && (
            <span
              className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                currentAction === 'BAN'
                  ? 'bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/40'
                  : isBlue
                  ? 'bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/40'
                  : 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40'
              }`}
            >
              {currentAction}ING
            </span>
          )}
        </div>

        {/* Bans Strip */}
        <div>
          <div className="mb-1.5 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-rose-400">
            <Ban className="h-3 w-3" />
            Bans ({bans.length}/2)
          </div>
          <div className="grid grid-cols-2 gap-2">
            {[0, 1].map((idx) => {
              const b = bans[idx];
              return (
                <div
                  key={idx}
                  className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs ${
                    b
                      ? 'border-rose-500/40 bg-rose-950/30 text-rose-200'
                      : 'border-dashed border-slate-800 bg-slate-950/60 text-slate-600'
                  }`}
                >
                  <Ban className="h-3 w-3 shrink-0 text-rose-400/70" />
                  <span className="truncate font-semibold">{b ? b.name : `Ban #${idx + 1}`}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Picks Roster */}
        <div>
          <div className="mb-1.5 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
            <span>Drafted Lineup ({picks.length}/{teamSize})</span>
          </div>
          <div className="space-y-2">
            {slots.map((hero, idx) => (
              <div
                key={idx}
                className={`flex items-center justify-between rounded-xl border px-3 py-2.5 text-xs transition ${
                  hero
                    ? isBlue
                      ? 'border-cyan-500/35 bg-cyan-950/20'
                      : 'border-rose-500/35 bg-rose-950/20'
                    : 'border-dashed border-slate-800 bg-slate-950/50 text-slate-600'
                }`}
              >
                {hero ? (
                  <>
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="font-mono-num flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[10px] font-extrabold"
                        style={{ backgroundColor: `${hero.accent}25`, color: hero.accent }}
                      >
                        {hero.abbr}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate font-bold text-white">{hero.name}</div>
                        <div className="text-[10px] text-slate-400">{hero.subRole}</div>
                      </div>
                    </div>
                    <span className="rounded bg-slate-900 px-1.5 py-0.5 text-[10px] font-semibold text-slate-300">
                      {roleMeta[hero.role].short}
                    </span>
                  </>
                ) : (
                  <span className="font-mono-num text-[11px]">Pick Slot #{idx + 1}</span>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Live Synergy Tags + Role Balance Audit */}
      <div className="mt-4 space-y-2.5 border-t border-slate-800 pt-3">
        <div>
          <div className="mb-1.5 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-amber-300">
            <Sparkles className="h-3 w-3" />
            Comp Synergy Tags
          </div>
          {analysis.synergies.length === 0 ? (
            <div className="text-[11px] text-slate-500">Draft 2+ matching heroes to detect comp identity...</div>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {analysis.synergies.map((s) => (
                <span key={s.tag} className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${s.tone}`}>
                  {s.tag}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Role Balance Warnings */}
        {analysis.warnings.length > 0 ? (
          <div className="space-y-1">
            {analysis.warnings.map((w) => (
              <div
                key={w}
                className="flex items-start gap-1.5 rounded-lg border border-amber-500/40 bg-amber-950/30 px-2.5 py-1.5 text-[11px] text-amber-200"
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                <span>{w}</span>
              </div>
            ))}
          </div>
        ) : analysis.balanced ? (
          <div className="flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-950/30 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-300">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            Balanced Pro Role Composition ✓
          </div>
        ) : null}
      </div>
    </div>
  );
};
