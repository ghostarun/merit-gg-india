export type GameTitle = 'OW2' | 'Valorant' | 'Marvel Rivals';
export type PlayerRole = 'Tank' | 'DPS' | 'Support' | 'Flex';

export interface LadderEntry {
  id: string;
  playerId: string;
  game: GameTitle;
  rating: number;
  rd: number;
  volatility: number;
  wins: number;
  losses: number;
  streak: number;
  updatedAt: string;
  handle: string;
  city: string;
  primaryRole: PlayerRole;
  secondaryRole: PlayerRole;
  heroPool: string[];
  meritRank: number;
  tier: 'SOVEREIGN' | 'APEX' | 'VANGUARD' | 'CONTENDER' | 'PROSPECT';
  winRate: number;
}

export interface RubricScores {
  mechanics: number;
  positioning: number;
  commsTiming: number;
  ultEconomy: number;
  adaptability: number;
}

export interface TryoutPublicView {
  id: string;
  candidateCode: string;
  game: GameTitle;
  role: PlayerRole;
  heroPool: string[];
  vodUrl: string;
  vodTitle: string;
  durationSec: number;
  submittedAt: string;
  reviewCount: number;
  requiredReviews: number;
  isRevealed: boolean;
  blindStatus: 'BLIND_LOCKED' | 'MERIT_REVEALED';
  meritScore: number | null;
  meritTier: string | null;
  rubricAverages: RubricScores | null;
  reviews: Array<{
    id: string;
    reviewerAlias: string;
    mechanics: number;
    positioning: number;
    commsTiming: number;
    ultEconomy: number;
    adaptability: number;
    weightedScore: number;
    summary: string;
    createdAt: string;
  }>;
  revealedIdentity: {
    playerHandle: string;
    city: string;
    regionTag: string;
    pastOrgs: string;
    discordTag: string;
    isNri: boolean;
    revealedAt: string;
  } | null;
}

export interface PugCandidate {
  playerId: string;
  handle: string;
  city: string;
  primaryRole: PlayerRole;
  secondaryRole: PlayerRole;
  heroPool: string[];
  rating: number;
  rd: number;
  volatility: number;
}

export interface PugSplitOption {
  teamA: PugCandidate[];
  teamB: PugCandidate[];
  avgRatingA: number;
  avgRatingB: number;
  ratingDelta: number;
  winProbA: number;
  winProbB: number;
  roleScore: number;
  fairnessIndex: number;
  roleCoverageA: Record<PlayerRole, number>;
  roleCoverageB: Record<PlayerRole, number>;
}

export interface PugSolveResult {
  game: GameTitle;
  teamSize: number;
  bestSplit: PugSplitOption;
  alternatives: PugSplitOption[];
  evaluatedSplits: number;
}

export interface PugHistoryRecord {
  id: string;
  game: GameTitle;
  mapName: string;
  teamA: Array<{ playerId: string; handle: string; ratingBefore: number; ratingDelta: number }>;
  teamB: Array<{ playerId: string; handle: string; ratingBefore: number; ratingDelta: number }>;
  winner: 'A' | 'B';
  winProbA: number;
  ratingDeltaPreMatch: number;
  createdAt: string;
}

export interface VetoRoom {
  id: string;
  title: string;
  game: GameTitle;
  format: 'BO1' | 'BO3';
  teamA: string;
  teamB: string;
  mapPool: string[];
  bannedMaps: string[];
  pickedMaps: Array<{ mapName: string; pickedBy: 'A' | 'B' | 'DECIDER' }>;
  remainingMaps: string[];
  currentStepIndex: number;
  currentTurnTeam: 'A' | 'B' | null;
  currentAction: 'BAN' | 'PICK' | null;
  status: 'ACTIVE' | 'COMPLETED';
  turnDurationSec: number;
  turnStartedAt: string;
  logs: Array<{
    stepIndex: number;
    team: 'A' | 'B' | 'SYSTEM';
    action: 'BAN' | 'PICK' | 'DECIDER';
    mapName: string;
    timestamp: string;
  }>;
  createdAt: string;
}

export interface TournamentTeam {
  id: string;
  name: string;
  tag: string;
  seed: number;
  city: string;
  playerIds: string[];
  avgRating: number;
}

export interface TournamentMatch {
  id: string;
  bracket: 'UPPER' | 'LOWER' | 'GRAND_FINAL';
  round: number;
  slot: number;
  label: string;
  teamAId: string | null;
  teamBId: string | null;
  scoreA: number;
  scoreB: number;
  bestOf: number;
  winnerId: string | null;
  loserId: string | null;
  status: 'PENDING' | 'READY' | 'COMPLETED';
  nextWinMatchId: string | null;
  nextWinSlot: 'A' | 'B' | null;
  nextLoseMatchId: string | null;
  nextLoseSlot: 'A' | 'B' | null;
  completedAt: string | null;
}

export interface Tournament {
  id: string;
  name: string;
  game: GameTitle;
  format: 'SINGLE_ELIM' | 'DOUBLE_ELIM';
  status: 'ACTIVE' | 'COMPLETED';
  championTeamId: string | null;
  teams: TournamentTeam[];
  matches: TournamentMatch[];
  createdAt: string;
}

export interface CoachingNote {
  id: string;
  tryoutId: string | null;
  candidateCode: string | null;
  game: GameTitle;
  mapName: string;
  timestampSec: number;
  category: 'Positioning' | 'Ult Economy' | 'Comms' | 'Micro' | 'Comp';
  author: string;
  note: string;
  createdAt: string;
}

export interface ScrimLog {
  id: string;
  game: GameTitle;
  opponent: string;
  mapName: string;
  scoreUs: number;
  scoreThem: number;
  result: 'WIN' | 'LOSS' | 'DRAW';
  mvp: string;
  keyMistake: string;
  nextScrimDrill: string;
  coachAuthor: string;
  createdAt: string;
}

export interface ScrimSummary {
  total: number;
  wins: number;
  losses: number;
  draws: number;
  decided: number;
  winRate: number;
  latestMvp: string | null;
  latestMapName: string | null;
  truncated: boolean;
}

export type DiscordEmbedType = 'balanced_pug' | 'ladder_top5' | 'tryout_reveal';

export interface DiscordEmbedField {
  name: string;
  value: string;
  inline?: boolean;
}

export interface DiscordEmbed {
  title: string;
  description?: string;
  color: number;
  author?: {
    name: string;
    icon_url?: string;
  };
  fields: DiscordEmbedField[];
  footer?: {
    text: string;
  };
  timestamp?: string;
}

export interface DiscordWebhookPayload {
  username: string;
  avatar_url?: string;
  content?: string;
  allowed_mentions?: {
    parse: string[];
  };
  embeds: DiscordEmbed[];
}

export interface DiscordEmbedPreviewResponse {
  ok: boolean;
  type: DiscordEmbedType;
  payload: DiscordWebhookPayload;
  markdown: string;
  meta: Record<string, unknown>;
}

export interface OverviewPayload {
  playersCount: number;
  tryoutsTotal: number;
  blindLockedCount: number;
  revealedCount: number;
  totalReviews: number;
  pugsPlayed: number;
  activeTournaments: number;
  activeVetos: number;
  coachingNotesCount: number;
  scrimLogsCount?: number;
  zeroPoliticsScore: string;
  topPlayersByGame: Record<GameTitle, LadderEntry[]>;
  mapPools: Record<GameTitle, string[]>;
}
