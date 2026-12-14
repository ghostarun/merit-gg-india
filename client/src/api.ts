import type {
  CoachingNote,
  DiscordEmbedPreviewResponse,
  DiscordEmbedType,
  GameTitle,
  LadderEntry,
  OverviewPayload,
  PlayerRole,
  PugHistoryRecord,
  PugSolveResult,
  ScrimLog,
  ScrimSummary,
  Tournament,
  TryoutPublicView,
  VetoRoom,
} from './types';

export class ApiError extends Error {
  public readonly status: number;
  public readonly code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errPayload = data as { error?: string; code?: string };
    throw new ApiError(errPayload.error || `Request failed (${res.status})`, res.status, errPayload.code);
  }
  return data as T;
}

export const api = {
  getOverview: () => req<OverviewPayload>('/api/overview'),
  getLadder: (game: GameTitle) => req<{ game: GameTitle; entries: LadderEntry[] }>(`/api/ladder?game=${encodeURIComponent(game)}`),
  createPlayer: (body: {
    handle: string;
    city: string;
    primaryRole: PlayerRole;
    secondaryRole: PlayerRole;
    heroPool: string[];
    isNri?: boolean;
    pastOrgs?: string;
    discordTag?: string;
  }) => req<{ player: unknown }>('/api/players', { method: 'POST', body: JSON.stringify(body) }),

  getTryouts: (game?: GameTitle) =>
    req<{ tryouts: TryoutPublicView[] }>(game ? `/api/tryouts?game=${encodeURIComponent(game)}` : '/api/tryouts'),
  submitTryout: (body: {
    playerHandle: string;
    city: string;
    isNri: boolean;
    pastOrgs: string;
    discordTag: string;
    game: GameTitle;
    role: PlayerRole;
    heroPool: string[];
    vodUrl: string;
    vodTitle: string;
    durationSec: number;
  }) => req<{ tryout: TryoutPublicView }>('/api/tryouts', { method: 'POST', body: JSON.stringify(body) }),
  submitReview: (
    tryoutId: string,
    body: {
      reviewerAlias: string;
      mechanics: number;
      positioning: number;
      commsTiming: number;
      ultEconomy: number;
      adaptability: number;
      summary: string;
    }
  ) =>
    req<{ tryout: TryoutPublicView; justUnlocked: boolean }>(`/api/tryouts/${tryoutId}/reviews`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  solvePug: (game: GameTitle, playerIds: string[]) =>
    req<PugSolveResult>('/api/pugs/solve', { method: 'POST', body: JSON.stringify({ game, playerIds }) }),
  commitPug: (body: {
    game: GameTitle;
    mapName: string;
    teamAIds: string[];
    teamBIds: string[];
    winner: 'A' | 'B';
  }) => req<{ match: PugHistoryRecord; ladder: LadderEntry[] }>('/api/pugs/commit', { method: 'POST', body: JSON.stringify(body) }),
  getPugHistory: (game?: GameTitle) =>
    req<{ history: PugHistoryRecord[] }>(game ? `/api/pugs/history?game=${encodeURIComponent(game)}` : '/api/pugs/history'),

  getTournaments: (game?: GameTitle) =>
    req<{ tournaments: Tournament[] }>(game ? `/api/tournaments?game=${encodeURIComponent(game)}` : '/api/tournaments'),
  createTournament: (body: { name: string; game: GameTitle; format: 'SINGLE_ELIM' | 'DOUBLE_ELIM'; teamNames?: string[] }) =>
    req<{ tournament: Tournament }>('/api/tournaments', { method: 'POST', body: JSON.stringify(body) }),
  reportTournamentMatch: (tournamentId: string, matchId: string, scoreA: number, scoreB: number) =>
    req<{ tournament: Tournament; glickoChanges: Array<{ playerId: string; ratingDelta: number }> }>(
      `/api/tournaments/${tournamentId}/matches/${matchId}/report`,
      { method: 'POST', body: JSON.stringify({ scoreA, scoreB }) }
    ),

  getVetos: (game?: GameTitle) =>
    req<{ vetos: VetoRoom[]; mapPools: Record<GameTitle, string[]> }>(
      game ? `/api/vetos?game=${encodeURIComponent(game)}` : '/api/vetos'
    ),
  createVeto: (body: {
    title: string;
    game: GameTitle;
    format: 'BO1' | 'BO3';
    teamA: string;
    teamB: string;
    turnDurationSec?: number;
  }) => req<{ veto: VetoRoom }>('/api/vetos', { method: 'POST', body: JSON.stringify(body) }),
  performVetoAction: (vetoId: string, team: 'A' | 'B', mapName: string) =>
    req<{ veto: VetoRoom }>(`/api/vetos/${vetoId}/action`, {
      method: 'POST',
      body: JSON.stringify({ team, mapName }),
    }),

  getNotes: (tryoutId?: string) =>
    req<{ notes: CoachingNote[] }>(tryoutId ? `/api/notes?tryoutId=${encodeURIComponent(tryoutId)}` : '/api/notes'),
  addNote: (body: {
    tryoutId?: string | null;
    game: GameTitle;
    mapName: string;
    timestampSec: number;
    category: CoachingNote['category'];
    author: string;
    note: string;
  }) => req<{ note: CoachingNote }>('/api/notes', { method: 'POST', body: JSON.stringify(body) }),
  deleteNote: (id: string) => req<{ ok: boolean }>(`/api/notes/${id}`, { method: 'DELETE' }),

  // ---- v4 Coach Scrim Scorecards ----
  getScrims: (game?: GameTitle) =>
    req<{ scrims: ScrimLog[]; summary: ScrimSummary }>(
      game ? `/api/scrims?game=${encodeURIComponent(game)}` : '/api/scrims'
    ),
  addScrim: (body: {
    game: GameTitle;
    opponent: string;
    mapName: string;
    scoreUs: number;
    scoreThem: number;
    mvp: string;
    keyMistake: string;
    nextScrimDrill: string;
    coachAuthor?: string;
  }) => req<{ scrim: ScrimLog }>('/api/scrims', { method: 'POST', body: JSON.stringify(body) }),
  deleteScrim: (id: string) => req<{ ok: boolean }>(`/api/scrims/${id}`, { method: 'DELETE' }),

  // ---- v3 Discord Rich Embed Announcements ----
  previewDiscordEmbed: (body: {
    type: DiscordEmbedType;
    game?: GameTitle;
    playerIds?: string[];
    mapName?: string;
    tryoutId?: string;
    candidateCode?: string;
  }) =>
    req<DiscordEmbedPreviewResponse>('/api/discord/embed-preview', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  announceDiscordEmbed: (body: {
    type: DiscordEmbedType;
    game?: GameTitle;
    playerIds?: string[];
    mapName?: string;
    tryoutId?: string;
    candidateCode?: string;
    webhookUrl?: string;
    dryRun?: boolean;
  }) =>
    req<DiscordEmbedPreviewResponse & { delivered: boolean; dryRun?: boolean; discordStatus?: number }>(
      '/api/discord/announce',
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    ),
};
