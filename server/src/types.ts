export type GameTitle = 'OW2' | 'Valorant' | 'Marvel Rivals';

export type PlayerRole = 'Tank' | 'DPS' | 'Support' | 'Flex';

export interface Player {
  id: string;
  handle: string;
  city: string;
  regionTag: string;
  primaryRole: PlayerRole;
  secondaryRole: PlayerRole;
  heroPool: string[];
  isNri: boolean;
  pastOrgs: string;
  discordTag: string;
  createdAt: string;
}

export interface PlayerRating {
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
}

export interface LadderEntry extends PlayerRating {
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
  mechanics: number; // 1-10
  positioning: number; // 1-10
  commsTiming: number; // 1-10
  ultEconomy: number; // 1-10
  adaptability: number; // 1-10
}

export interface TryoutSubmissionRow {
  id: string;
  candidateCode: string;
  playerId: string | null;
  playerHandle: string;
  city: string;
  regionTag: string;
  isNri: number;
  pastOrgs: string;
  discordTag: string;
  game: GameTitle;
  role: PlayerRole;
  heroPoolJson: string;
  vodUrl: string;
  vodTitle: string;
  durationSec: number;
  submittedAt: string;
  revealedAt: string | null;
}

export interface TryoutReviewRow {
  id: string;
  tryoutId: string;
  reviewerAlias: string;
  mechanics: number;
  positioning: number;
  commsTiming: number;
  ultEconomy: number;
  adaptability: number;
  weightedScore: number;
  summary: string;
  createdAt: string;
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
  fairnessIndex: number; // 0-100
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

export type VetoFormat = 'BO1' | 'BO3';

export type VetoActionType = 'BAN' | 'PICK' | 'DECIDER';

export interface VetoStepLog {
  stepIndex: number;
  team: 'A' | 'B' | 'SYSTEM';
  action: VetoActionType;
  mapName: string;
  timestamp: string;
}

export interface VetoRoom {
  id: string;
  title: string;
  game: GameTitle;
  format: VetoFormat;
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
  logs: VetoStepLog[];
  createdAt: string;
}

export type BracketFormat = 'SINGLE_ELIM' | 'DOUBLE_ELIM';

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
  format: BracketFormat;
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
