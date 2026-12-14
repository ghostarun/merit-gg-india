import type { GameTitle, VetoFormat, VetoRoom } from '../types.js';

export const GAME_MAP_POOLS: Record<GameTitle, string[]> = {
  OW2: [
    "King's Row",
    'Ilios',
    'Lijiang Tower',
    'Dorado',
    'Route 66',
    'Watchpoint: Gibraltar',
    'Oasis',
  ],
  Valorant: ['Ascent', 'Bind', 'Haven', 'Split', 'Lotus', 'Sunset', 'Pearl'],
  'Marvel Rivals': [
    'Tokyo 2099: Shin-Shibuya',
    'Yggsgard: Royal Palace',
    "Wakanda: Birnin T'Challa",
    'Klyntar: Symbiotic Surface',
    'Hydra Charteris Base',
    'Midtown',
    'Asgard: Yggdrasill Path',
  ],
};

interface SequenceStep {
  team: 'A' | 'B';
  action: 'BAN' | 'PICK';
}

const VETO_SEQUENCES: Record<VetoFormat, SequenceStep[]> = {
  BO1: [
    { team: 'A', action: 'BAN' },
    { team: 'B', action: 'BAN' },
    { team: 'A', action: 'BAN' },
    { team: 'B', action: 'BAN' },
    { team: 'A', action: 'BAN' },
    { team: 'B', action: 'BAN' },
  ],
  BO3: [
    { team: 'A', action: 'BAN' },
    { team: 'B', action: 'BAN' },
    { team: 'A', action: 'PICK' },
    { team: 'B', action: 'PICK' },
    { team: 'A', action: 'BAN' },
    { team: 'B', action: 'BAN' },
  ],
};

export function createVetoRoom(params: {
  id: string;
  title: string;
  game: GameTitle;
  format: VetoFormat;
  teamA: string;
  teamB: string;
  turnDurationSec?: number;
}): VetoRoom {
  const mapPool = [...GAME_MAP_POOLS[params.game]];
  const seq = VETO_SEQUENCES[params.format];
  const now = new Date().toISOString();

  return {
    id: params.id,
    title: params.title,
    game: params.game,
    format: params.format,
    teamA: params.teamA,
    teamB: params.teamB,
    mapPool,
    bannedMaps: [],
    pickedMaps: [],
    remainingMaps: [...mapPool],
    currentStepIndex: 0,
    currentTurnTeam: seq[0].team,
    currentAction: seq[0].action,
    status: 'ACTIVE',
    turnDurationSec: params.turnDurationSec ?? 45,
    turnStartedAt: now,
    logs: [],
    createdAt: now,
  };
}

export function applyVetoAction(room: VetoRoom, team: 'A' | 'B', mapName: string): VetoRoom {
  if (room.status === 'COMPLETED') {
    throw new Error('Map veto is already completed.');
  }

  const seq = VETO_SEQUENCES[room.format];
  const step = seq[room.currentStepIndex];
  if (!step) {
    throw new Error('Invalid veto state: no remaining steps.');
  }

  if (team !== step.team) {
    throw new Error(`Out-of-turn action: expected Team ${step.team} to ${step.action}.`);
  }

  if (!room.remainingMaps.includes(mapName)) {
    throw new Error(`Map "${mapName}" is not available in the remaining pool.`);
  }

  const now = new Date().toISOString();
  const nextRemaining = room.remainingMaps.filter((m) => m !== mapName);
  const nextBanned = [...room.bannedMaps];
  const nextPicked = [...room.pickedMaps];
  const nextLogs = [
    ...room.logs,
    {
      stepIndex: room.currentStepIndex,
      team,
      action: step.action,
      mapName,
      timestamp: now,
    },
  ];

  if (step.action === 'BAN') {
    nextBanned.push(mapName);
  } else {
    nextPicked.push({ mapName, pickedBy: team });
  }

  const nextStepIndex = room.currentStepIndex + 1;
  const isComplete = nextStepIndex >= seq.length || nextRemaining.length <= 1;

  if (isComplete) {
    // Automatically lock remaining map as DECIDER
    if (nextRemaining.length === 1) {
      const decider = nextRemaining[0];
      nextPicked.push({ mapName: decider, pickedBy: 'DECIDER' });
      nextLogs.push({
        stepIndex: nextStepIndex,
        team: 'SYSTEM',
        action: 'DECIDER',
        mapName: decider,
        timestamp: now,
      });
    }

    return {
      ...room,
      bannedMaps: nextBanned,
      pickedMaps: nextPicked,
      remainingMaps: [],
      currentStepIndex: nextStepIndex,
      currentTurnTeam: null,
      currentAction: null,
      status: 'COMPLETED',
      turnStartedAt: now,
      logs: nextLogs,
    };
  }

  const upcoming = seq[nextStepIndex];
  return {
    ...room,
    bannedMaps: nextBanned,
    pickedMaps: nextPicked,
    remainingMaps: nextRemaining,
    currentStepIndex: nextStepIndex,
    currentTurnTeam: upcoming.team,
    currentAction: upcoming.action,
    status: 'ACTIVE',
    turnStartedAt: now,
    logs: nextLogs,
  };
}
