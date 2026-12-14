import React, { useEffect, useState } from 'react';
import {
  Trophy,
  Swords,
  Plus,
  Timer,
  Ban,
  CheckCircle2,
  Crown,
  X,
  Map as MapIcon,
  Download,
  ClipboardList,
  AlertTriangle,
  Target,
  Award,
  Trash2,
} from 'lucide-react';
import { api } from '../api';
import type { GameTitle, ScrimLog, ScrimSummary, Tournament, TournamentMatch, VetoRoom } from '../types';

interface Props {
  activeGame: GameTitle;
  refreshTick: number;
  onNotify: (msg: string, tone?: 'success' | 'info' | 'error') => void;
}

function getMapStyle(mapName: string): { accent: string; mode: string } {
  const n = mapName.toLowerCase();
  if (n.includes('king') || n.includes('hollywood') || n.includes('midtown')) return { accent: '#f59e0b', mode: 'HYBRID' };
  if (n.includes('ilios') || n.includes('lijiang') || n.includes('oasis') || n.includes('wakanda') || n.includes('royal'))
    return { accent: '#06b6d4', mode: 'CONTROL' };
  if (n.includes('dorado') || n.includes('route') || n.includes('gibraltar') || n.includes('yggdrasill'))
    return { accent: '#a855f7', mode: 'ESCORT' };
  if (n.includes('shibuya') || n.includes('klyntar') || n.includes('hydra')) return { accent: '#ec4899', mode: 'CONVERGENCE' };
  return { accent: '#10b981', mode: 'TACTICAL' };
}

export const CupVetoModule: React.FC<Props> = ({ activeGame, refreshTick, onNotify }) => {
  const [subTab, setSubTab] = useState<'bracket' | 'veto' | 'scrims'>('bracket');
  const [tournaments, setTournaments] = useState<Tournament[]>([]);
  const [selectedCupId, setSelectedCupId] = useState<string | null>(null);
  const [vetos, setVetos] = useState<VetoRoom[]>([]);
  const [selectedVetoId, setSelectedVetoId] = useState<string | null>(null);
  const [mapPools, setMapPools] = useState<Record<GameTitle, string[]>>({
    OW2: ["King's Row", 'Ilios', 'Lijiang Tower', 'Dorado', 'Route 66', 'Watchpoint: Gibraltar', 'Oasis'],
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
  });

  // v4 Scrim Scorecard state (server-computed exact KPI summary, never truncated at LIMIT 50)
  const [scrims, setScrims] = useState<ScrimLog[]>([]);
  const [scrimSummary, setScrimSummary] = useState<ScrimSummary>({
    total: 0,
    wins: 0,
    losses: 0,
    draws: 0,
    decided: 0,
    winRate: 0,
    latestMvp: null,
    latestMapName: null,
    truncated: false,
  });
  const [totalScrimsAllGames, setTotalScrimsAllGames] = useState(0);
  const [scrimFilter, setScrimFilter] = useState<GameTitle | 'ALL'>('ALL');
  const [savingScrim, setSavingScrim] = useState(false);
  const [scrimForm, setScrimForm] = useState({
    game: activeGame as GameTitle,
    opponent: 'Mumbai Flashpoint',
    mapName: "King's Row",
    scoreUs: 2,
    scoreThem: 1,
    mvp: 'KaveriBall',
    keyMistake: '',
    nextScrimDrill: '',
    coachAuthor: 'Coach_Tarun',
  });

  // Score modal state
  const [scoreModal, setScoreModal] = useState<{ cup: Tournament; match: TournamentMatch } | null>(null);
  const [scoreA, setScoreA] = useState(2);
  const [scoreB, setScoreB] = useState(1);

  // Create Cup Modal
  const [showCreateCup, setShowCreateCup] = useState(false);
  const [newCup, setNewCup] = useState({
    name: 'Chennai & Bengaluru Weekend Open',
    game: activeGame as GameTitle,
    format: 'DOUBLE_ELIM' as 'SINGLE_ELIM' | 'DOUBLE_ELIM',
  });

  // Create Veto Modal
  const [showCreateVeto, setShowCreateVeto] = useState(false);
  const [newVeto, setNewVeto] = useState({
    title: 'Weekend Cup Grand Final Map Veto',
    game: activeGame as GameTitle,
    format: 'BO3' as 'BO1' | 'BO3',
    teamA: 'Chennai Dive Syndicate',
    teamB: 'Bengaluru Apex Five',
  });

  // Live countdown timer for Veto Room
  const [remainingSec, setRemainingSec] = useState(45);

  const loadScrims = async (filter: GameTitle | 'ALL' = scrimFilter) => {
    try {
      const scrimRes = await api.getScrims(filter === 'ALL' ? undefined : filter);
      setScrims(scrimRes.scrims);
      if (scrimRes.summary) {
        setScrimSummary(scrimRes.summary);
        if (filter === 'ALL') {
          setTotalScrimsAllGames(scrimRes.summary.total);
        }
      }
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  const loadAll = async () => {
    try {
      const [cupRes, vetoRes, scrimRes] = await Promise.all([
        api.getTournaments(),
        api.getVetos(),
        api.getScrims(scrimFilter === 'ALL' ? undefined : scrimFilter),
      ]);
      setTournaments(cupRes.tournaments);
      if (!selectedCupId && cupRes.tournaments.length > 0) {
        setSelectedCupId(cupRes.tournaments[0].id);
      }
      setVetos(vetoRes.vetos);
      if (vetoRes.mapPools) {
        setMapPools(vetoRes.mapPools);
      }
      if (!selectedVetoId && vetoRes.vetos.length > 0) {
        setSelectedVetoId(vetoRes.vetos[0].id);
      }
      setScrims(scrimRes.scrims);
      if (scrimRes.summary) {
        setScrimSummary(scrimRes.summary);
        if (scrimFilter === 'ALL') {
          setTotalScrimsAllGames(scrimRes.summary.total);
        }
      }
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  useEffect(() => {
    loadAll();
  }, [refreshTick]);

  useEffect(() => {
    loadScrims(scrimFilter);
  }, [scrimFilter]);

  useEffect(() => {
    setNewCup((c) => ({ ...c, game: activeGame }));
    setNewVeto((v) => ({ ...v, game: activeGame }));
    const firstMap = mapPools[activeGame]?.[0] ?? 'Ilios';
    setScrimForm((s) => ({ ...s, game: activeGame, mapName: firstMap }));
  }, [activeGame]);

  const activeCup = tournaments.find((t) => t.id === selectedCupId) ?? tournaments[0] ?? null;
  const activeVeto = vetos.find((v) => v.id === selectedVetoId) ?? vetos[0] ?? null;

  useEffect(() => {
    if (!activeVeto || activeVeto.status !== 'ACTIVE') {
      setRemainingSec(0);
      return;
    }
    const tick = () => {
      const elapsed = Math.floor((Date.now() - new Date(activeVeto.turnStartedAt).getTime()) / 1000);
      const rem = activeVeto.turnDurationSec - (elapsed % activeVeto.turnDurationSec);
      setRemainingSec(Math.max(1, rem));
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [activeVeto?.id, activeVeto?.turnStartedAt, activeVeto?.status]);

  const handleReportScore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scoreModal) return;
    try {
      const res = await api.reportTournamentMatch(scoreModal.cup.id, scoreModal.match.id, Number(scoreA), Number(scoreB));
      setScoreModal(null);
      onNotify(
        `Match ${scoreModal.match.label} locked (${scoreA}-${scoreB})! Bracket advanced & ${res.glickoChanges.length} Glicko-2 ratings updated.`,
        'success'
      );
      await loadAll();
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  const handleCreateCup = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.createTournament(newCup);
      setShowCreateCup(false);
      setSelectedCupId(res.tournament.id);
      onNotify(`Created 8-team ${newCup.format.replace('_', ' ')} bracket: ${res.tournament.name}`, 'success');
      await loadAll();
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  const handleCreateVeto = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.createVeto(newVeto);
      setShowCreateVeto(false);
      setSelectedVetoId(res.veto.id);
      onNotify(`Live ${newVeto.format} Map-Veto Room opened!`, 'success');
      await loadAll();
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  const handleVetoClick = async (mapName: string) => {
    if (!activeVeto || activeVeto.status !== 'ACTIVE' || !activeVeto.currentTurnTeam) return;
    try {
      const res = await api.performVetoAction(activeVeto.id, activeVeto.currentTurnTeam, mapName);
      onNotify(
        res.veto.status === 'COMPLETED'
          ? `Veto complete! Final map rotation locked.`
          : `Team ${activeVeto.currentTurnTeam} ${activeVeto.currentAction}ED ${mapName}.`,
        'success'
      );
      await loadAll();
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  const handleCreateScrim = async (e: React.FormEvent) => {
    e.preventDefault();
    const scoreUsNum = Number(scrimForm.scoreUs);
    const scoreThemNum = Number(scrimForm.scoreThem);
    if (scoreUsNum === 0 && scoreThemNum === 0) {
      onNotify('Empty 0-0 scrim scorecards cannot be logged. Enter the actual map score.', 'error');
      return;
    }
    if (scoreUsNum === 30 && scoreThemNum === 30) {
      onNotify('30-30 tie scorecards are not permitted.', 'error');
      return;
    }
    if (!scrimForm.keyMistake.trim() || !scrimForm.nextScrimDrill.trim()) {
      onNotify('Fill in both Key Mistake and Next Scrim Drill before saving.', 'error');
      return;
    }
    setSavingScrim(true);
    try {
      const res = await api.addScrim({
        game: scrimForm.game,
        opponent: scrimForm.opponent.trim(),
        mapName: scrimForm.mapName,
        scoreUs: scoreUsNum,
        scoreThem: scoreThemNum,
        mvp: scrimForm.mvp.trim(),
        keyMistake: scrimForm.keyMistake.trim(),
        nextScrimDrill: scrimForm.nextScrimDrill.trim(),
        coachAuthor: scrimForm.coachAuthor.trim(),
      });
      setScrimForm((s) => ({ ...s, keyMistake: '', nextScrimDrill: '' }));
      onNotify(
        `Saved ${res.scrim.result} scrim scorecard on ${res.scrim.mapName} (${res.scrim.scoreUs}-${res.scrim.scoreThem}) to SQLite!`,
        'success'
      );
      await loadAll();
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setSavingScrim(false);
    }
  };

  const handleDeleteScrim = async (id: string) => {
    try {
      await api.deleteScrim(id);
      onNotify('Removed scrim scorecard from log.', 'info');
      await loadAll();
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  const filteredScrims = scrims;
  const scrimWins = scrimSummary.wins;
  const scrimLosses = scrimSummary.losses;
  const scrimDraws = scrimSummary.draws;
  const scrimWinRate = scrimSummary.winRate;

  const teamName = (cup: Tournament, teamId: string | null) => {
    if (!teamId) return 'TBD';
    const t = cup.teams.find((x) => x.id === teamId);
    return t ? `[${t.tag}] ${t.name}` : 'TBD';
  };

  return (
    <div className="space-y-5">
      {/* Header + Sub-tabs */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-2xl font-bold text-white">
            <Trophy className="h-6 w-6 text-emerald-400" />
            Weekend Cup Brackets &amp; Live Map-Veto Room
          </h2>
          <p className="text-xs text-slate-400">
            8-team Double/Single Elimination brackets with automatic Glicko-2 updates + broadcast Map-Veto room with shot clock.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex flex-wrap rounded-xl border border-slate-700 bg-slate-900 p-1">
            <button
              onClick={() => setSubTab('bracket')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
                subTab === 'bracket' ? 'bg-emerald-500 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              <Trophy className="h-3.5 w-3.5" />
              Weekend Cup Bracket
            </button>
            <button
              onClick={() => setSubTab('veto')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
                subTab === 'veto' ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              <MapIcon className="h-3.5 w-3.5" />
              Live Map-Veto Room
            </button>
            <button
              onClick={() => setSubTab('scrims')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
                subTab === 'scrims' ? 'bg-cyan-500 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              <ClipboardList className="h-3.5 w-3.5" />
              Scrim Scorecard
              <span
                className={`font-mono-num rounded px-1.5 py-0.5 text-[10px] ${
                  subTab === 'scrims' ? 'bg-slate-950/25 text-slate-950' : 'bg-slate-800 text-cyan-300'
                }`}
              >
                {scrimFilter === 'ALL' ? scrimSummary.total : totalScrimsAllGames || scrimSummary.total}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* ================= TAB 1: BRACKET ================= */}
      {subTab === 'bracket' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              {tournaments.map((c) => (
                <button
                  key={c.id}
                  onClick={() => setSelectedCupId(c.id)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                    activeCup?.id === c.id
                      ? 'border-emerald-400 bg-emerald-500/15 text-emerald-200'
                      : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
                  }`}
                >
                  {c.name} ({c.game})
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  const a = document.createElement('a');
                  a.href = '/api/export/tournaments.json';
                  a.download = 'merit-gg-tournaments-all.json';
                  a.click();
                  onNotify('Exported Weekend Cup Brackets JSON!', 'success');
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/20"
              >
                <Download className="h-3.5 w-3.5" />
                Export JSON
              </button>
              <button
                onClick={() => setShowCreateCup(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400"
              >
                <Plus className="h-4 w-4" />
                New 8-Team Cup
              </button>
            </div>
          </div>

          {activeCup && (
            <div className="merit-card space-y-6 rounded-2xl p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-cyan-500/20 px-2 py-0.5 text-[10px] font-bold text-cyan-300">
                      {activeCup.game}
                    </span>
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                      {activeCup.format.replace('_', ' ')}
                    </span>
                  </div>
                  <h3 className="mt-1 text-xl font-bold text-white">{activeCup.name}</h3>
                </div>
                {activeCup.championTeamId ? (
                  <div className="inline-flex items-center gap-2 rounded-xl border border-amber-400/50 bg-amber-500/15 px-4 py-2 text-sm font-bold text-amber-300">
                    <Crown className="h-5 w-5" />
                    Champion: {teamName(activeCup, activeCup.championTeamId)}
                  </div>
                ) : (
                  <span className="text-xs text-slate-400">
                    Click <span className="font-semibold text-emerald-300">Report Score</span> on any READY match to advance &amp; update Glicko-2
                  </span>
                )}
              </div>

              {/* Upper Bracket + Grand Final */}
              <div>
                <h4 className="mb-3 text-xs font-bold uppercase tracking-wider text-cyan-300">
                  Upper Bracket &amp; Grand Final
                </h4>
                <div className="grid gap-4 md:grid-cols-4">
                  {[1, 2, 3, 5].map((round) => {
                    const roundMatches = activeCup.matches.filter(
                      (m) =>
                        (m.bracket === 'UPPER' && m.round === round) ||
                        (m.bracket === 'GRAND_FINAL' &&
                          ((activeCup.format === 'SINGLE_ELIM' && round === 3) ||
                            (activeCup.format === 'DOUBLE_ELIM' && round === 5)))
                    );
                    if (roundMatches.length === 0) return null;
                    return (
                      <div key={round} className="space-y-3">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                          {round === 1
                            ? 'Quarterfinals'
                            : round === 2
                            ? 'Semifinals'
                            : round === 3 && activeCup.format === 'SINGLE_ELIM'
                            ? 'Grand Final'
                            : round === 3
                            ? 'Upper Final'
                            : 'Grand Final'}
                        </div>
                        {roundMatches.map((m) => (
                          <MatchCard
                            key={m.id}
                            cup={activeCup}
                            match={m}
                            teamName={teamName}
                            onReport={() => {
                              setScoreModal({ cup: activeCup, match: m });
                              setScoreA(m.bestOf === 5 ? 3 : 2);
                              setScoreB(1);
                            }}
                          />
                        ))}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Lower Bracket (if Double Elim) */}
              {activeCup.format === 'DOUBLE_ELIM' && (
                <div className="border-t border-slate-800 pt-5">
                  <h4 className="mb-3 text-xs font-bold uppercase tracking-wider text-rose-300">
                    Lower Elimination Bracket
                  </h4>
                  <div className="grid gap-4 md:grid-cols-4">
                    {[1, 2, 3, 4].map((round) => {
                      const lowerMatches = activeCup.matches.filter((m) => m.bracket === 'LOWER' && m.round === round);
                      return (
                        <div key={round} className="space-y-3">
                          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                            {round === 1
                              ? 'Lower R1'
                              : round === 2
                              ? 'Lower R2'
                              : round === 3
                              ? 'Lower Semi'
                              : 'Lower Final'}
                          </div>
                          {lowerMatches.map((m) => (
                            <MatchCard
                              key={m.id}
                              cup={activeCup}
                              match={m}
                              teamName={teamName}
                              onReport={() => {
                                setScoreModal({ cup: activeCup, match: m });
                                setScoreA(2);
                                setScoreB(1);
                              }}
                            />
                          ))}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ================= TAB 3: v3 COACH SCRIM SCORECARD & POST-MATCH NOTES ================= */}
      {subTab === 'scrims' && (
        <div className="space-y-5">
          {/* Summary KPI Strip */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="merit-card rounded-xl p-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Logged Scrim Blocks</div>
              <div className="font-mono-num mt-1 text-2xl font-bold text-white">{scrimSummary.total}</div>
              <div className="mt-0.5 text-[11px] text-slate-400">
                {scrimSummary.truncated
                  ? `Showing latest ${filteredScrims.length} of ${scrimSummary.total} exact SQLite logs`
                  : 'Exact SQLite `scrim_logs` totals'}
              </div>
            </div>
            <div className="merit-card rounded-xl p-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Scrim Record</div>
              <div className="font-mono-num mt-1 text-2xl font-bold text-emerald-300">
                {scrimWins}W - {scrimLosses}L{scrimDraws > 0 ? ` - ${scrimDraws}D` : ''}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-400">
                {scrimSummary.decided > 0
                  ? `${scrimWinRate}% Decisive Win Rate${scrimDraws > 0 ? ` (excl. ${scrimDraws}D)` : ''}`
                  : scrimDraws > 0
                  ? `${scrimDraws} Draw(s) — No decided maps yet`
                  : '0% Map Win Rate'}
              </div>
            </div>
            <div className="merit-card rounded-xl p-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Latest Match MVP</div>
              <div className="mt-1 flex items-center gap-1.5 text-xl font-bold text-amber-300">
                <Award className="h-5 w-5" />
                {scrimSummary.latestMvp ?? filteredScrims[0]?.mvp ?? '—'}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-400">
                {scrimSummary.latestMapName ?? filteredScrims[0]?.mapName ?? 'Log a scrim below'}
              </div>
            </div>
            <div className="merit-card rounded-xl p-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Filter by Title</div>
              <div className="mt-2 flex flex-wrap gap-1">
                {(['ALL', 'OW2', 'Valorant', 'Marvel Rivals'] as const).map((g) => (
                  <button
                    key={g}
                    onClick={() => setScrimFilter(g)}
                    className={`rounded-md px-2 py-1 text-[11px] font-bold transition ${
                      scrimFilter === g
                        ? 'bg-cyan-500 text-slate-950'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {g === 'Marvel Rivals' ? 'Rivals' : g}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid gap-5 lg:grid-cols-12">
            {/* Left: Coach Scrim Scorecard Builder Form */}
            <form onSubmit={handleCreateScrim} className="merit-card space-y-3.5 rounded-2xl p-5 lg:col-span-5">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div>
                  <h3 className="flex items-center gap-2 text-base font-bold text-white">
                    <ClipboardList className="h-4 w-4 text-cyan-400" />
                    Coach Scrim Scorecard Builder
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Capture map scoreline, MVP, tactical mistake &amp; next scrim drill right after the block.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Game</label>
                  <select
                    value={scrimForm.game}
                    onChange={(e) => {
                      const nextGame = e.target.value as GameTitle;
                      setScrimForm({
                        ...scrimForm,
                        game: nextGame,
                        mapName: mapPools[nextGame]?.[0] ?? scrimForm.mapName,
                      });
                    }}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                  >
                    <option value="OW2">OW2</option>
                    <option value="Valorant">Valorant</option>
                    <option value="Marvel Rivals">Marvel Rivals</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Map</label>
                  <select
                    value={scrimForm.mapName}
                    onChange={(e) => setScrimForm({ ...scrimForm, mapName: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                  >
                    {(mapPools[scrimForm.game] ?? ['Ilios']).map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Opponent Squad</label>
                  <input
                    required
                    value={scrimForm.opponent}
                    onChange={(e) => setScrimForm({ ...scrimForm, opponent: e.target.value })}
                    placeholder="e.g. Deccan Vanguard"
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Match MVP</label>
                  <input
                    required
                    value={scrimForm.mvp}
                    onChange={(e) => setScrimForm({ ...scrimForm, mvp: e.target.value })}
                    placeholder="e.g. KaveriBall"
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-amber-200"
                  />
                </div>
              </div>

              {/* Score Row + Live Result Badge */}
              <div className="grid grid-cols-3 items-end gap-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
                <div>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-cyan-300">Our Score</label>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    value={scrimForm.scoreUs}
                    onChange={(e) => setScrimForm({ ...scrimForm, scoreUs: Number(e.target.value) })}
                    className="font-mono-num mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-base font-bold text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-rose-300">Enemy Score</label>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    value={scrimForm.scoreThem}
                    onChange={(e) => setScrimForm({ ...scrimForm, scoreThem: Number(e.target.value) })}
                    className="font-mono-num mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-base font-bold text-white"
                  />
                </div>
                <div className="flex flex-col items-center justify-center pb-1">
                  <span className="text-[10px] font-semibold uppercase text-slate-500">Outcome</span>
                  <span
                    className={`mt-1 rounded-lg px-3 py-1 text-xs font-extrabold ${
                      scrimForm.scoreUs === 0 && scrimForm.scoreThem === 0
                        ? 'bg-slate-800 text-slate-400'
                        : scrimForm.scoreUs > scrimForm.scoreThem
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : scrimForm.scoreUs < scrimForm.scoreThem
                        ? 'bg-rose-500/20 text-rose-300'
                        : 'bg-amber-500/20 text-amber-300'
                    }`}
                  >
                    {scrimForm.scoreUs === 0 && scrimForm.scoreThem === 0
                      ? 'INVALID'
                      : scrimForm.scoreUs > scrimForm.scoreThem
                      ? 'WIN'
                      : scrimForm.scoreUs < scrimForm.scoreThem
                      ? 'LOSS'
                      : 'DRAW'}
                  </span>
                </div>
              </div>
              {scrimForm.scoreUs === scrimForm.scoreThem && (
                <p className="text-[11px] text-amber-300/90">
                  {scrimForm.scoreUs === 0
                    ? '0-0 empty scorecards are rejected. Enter the final map score.'
                    : 'Equal non-zero score logs as DRAW (excluded from decisive win-rate denominator).'}
                </p>
              )}

              <div>
                <label className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-rose-300">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Key Mistake / Throw Moment
                </label>
                <textarea
                  required
                  rows={2}
                  value={scrimForm.keyMistake}
                  onChange={(e) => setScrimForm({ ...scrimForm, keyMistake: e.target.value })}
                  placeholder="e.g. Dry-engaged Point A choke without waiting for Kiriko Suzu cooldown..."
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                />
              </div>

              <div>
                <label className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                  <Target className="h-3.5 w-3.5" />
                  Next Scrim Drill (Actionable Fix)
                </label>
                <textarea
                  required
                  rows={2}
                  value={scrimForm.nextScrimDrill}
                  onChange={(e) => setScrimForm({ ...scrimForm, nextScrimDrill: e.target.value })}
                  placeholder="e.g. 15-min custom lobby drill syncing 3-2-1 Ball Piledriver with Tracer pulse..."
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                />
              </div>

              <div className="flex items-center gap-3">
                <div className="flex-1">
                  <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Coach / Analyst</label>
                  <input
                    value={scrimForm.coachAuthor}
                    onChange={(e) => setScrimForm({ ...scrimForm, coachAuthor: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
                  />
                </div>
                <button
                  type="submit"
                  disabled={savingScrim}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-cyan-500 px-4 py-2 text-xs font-bold text-slate-950 shadow-lg shadow-cyan-500/20 hover:bg-cyan-400 disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" />
                  {savingScrim ? 'Saving...' : 'Save Scrim Scorecard'}
                </button>
              </div>
            </form>

            {/* Right: Persisted Post-Match Scrim Scorecards Feed */}
            <div className="space-y-3 lg:col-span-7">
              {filteredScrims.length === 0 ? (
                <div className="merit-card rounded-2xl p-10 text-center text-xs text-slate-400">
                  No scrim scorecards logged for this game yet. Use the Coach Scrim Scorecard Builder on the left!
                </div>
              ) : (
                filteredScrims.map((scrim) => (
                  <div
                    key={scrim.id}
                    className="merit-card group rounded-2xl border border-slate-800/90 p-4 transition hover:border-slate-700"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-md px-2 py-0.5 font-mono-num text-[11px] font-extrabold ${
                            scrim.result === 'WIN'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : scrim.result === 'LOSS'
                              ? 'bg-rose-500/20 text-rose-300'
                              : 'bg-amber-500/20 text-amber-300'
                          }`}
                        >
                          {scrim.result} {scrim.scoreUs}-{scrim.scoreThem}
                        </span>
                        <span className="rounded bg-cyan-500/15 px-2 py-0.5 text-[10px] font-bold text-cyan-300">
                          {scrim.game}
                        </span>
                        <span className="text-sm font-bold text-white">{scrim.mapName}</span>
                        <span className="text-xs text-slate-400">vs {scrim.opponent}</span>
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="inline-flex items-center gap-1 rounded-lg border border-amber-400/35 bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold text-amber-200">
                          <Award className="h-3 w-3 text-amber-400" />
                          MVP: {scrim.mvp}
                        </span>
                        <button
                          onClick={() => handleDeleteScrim(scrim.id)}
                          title="Delete scorecard"
                          className="rounded p-1 text-slate-600 opacity-70 transition hover:bg-rose-500/15 hover:text-rose-400 group-hover:opacity-100"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <div className="rounded-xl border border-rose-500/25 bg-rose-950/15 p-3">
                        <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-rose-300">
                          <AlertTriangle className="h-3 w-3" />
                          Key Mistake
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-slate-200">{scrim.keyMistake}</p>
                      </div>
                      <div className="rounded-xl border border-emerald-500/25 bg-emerald-950/15 p-3">
                        <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                          <Target className="h-3 w-3" />
                          Next Scrim Drill
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-slate-200">{scrim.nextScrimDrill}</p>
                      </div>
                    </div>

                    <div className="mt-2.5 flex items-center justify-between text-[10px] text-slate-500">
                      <span>Logged by {scrim.coachAuthor}</span>
                      <span className="font-mono-num">{new Date(scrim.createdAt).toLocaleString()}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 2: LIVE MAP-VETO ROOM ================= */}
      {subTab === 'veto' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              {vetos.map((v) => (
                <button
                  key={v.id}
                  onClick={() => setSelectedVetoId(v.id)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                    activeVeto?.id === v.id
                      ? 'border-amber-400 bg-amber-500/15 text-amber-200'
                      : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
                  }`}
                >
                  {v.title} ({v.game})
                </button>
              ))}
            </div>
            <button
              onClick={() => setShowCreateVeto(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400"
            >
              <Plus className="h-4 w-4" />
              New Map-Veto Room
            </button>
          </div>

          {activeVeto && (
            <div className="merit-card space-y-5 rounded-2xl p-5">
              {/* Broadcast Turn Banner */}
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-700/80 bg-slate-950/90 p-4">
                <div>
                  <div className="flex items-center gap-2 text-xs font-bold">
                    <span className="rounded bg-cyan-500/20 px-2 py-0.5 text-cyan-300">{activeVeto.game}</span>
                    <span className="rounded bg-amber-500/20 px-2 py-0.5 text-amber-300">{activeVeto.format}</span>
                    <span className="text-slate-400">{activeVeto.title}</span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-3 text-lg font-bold">
                    <span className={activeVeto.currentTurnTeam === 'A' ? 'text-cyan-300 underline decoration-2 underline-offset-4' : 'text-slate-300'}>
                      {activeVeto.teamA}
                    </span>
                    <Swords className="h-4 w-4 text-slate-500" />
                    <span className={activeVeto.currentTurnTeam === 'B' ? 'text-rose-300 underline decoration-2 underline-offset-4' : 'text-slate-300'}>
                      {activeVeto.teamB}
                    </span>
                  </div>
                </div>

                {activeVeto.status === 'ACTIVE' ? (
                  <div className="flex items-center gap-3">
                    <div
                      className={`rounded-xl border px-4 py-2 text-center ${
                        activeVeto.currentAction === 'BAN'
                          ? 'border-rose-500/50 bg-rose-500/15 text-rose-200'
                          : 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                      }`}
                    >
                      <div className="text-[10px] font-bold uppercase tracking-wider">Current Action</div>
                      <div className="text-sm font-bold">
                        {activeVeto.currentTurnTeam === 'A' ? activeVeto.teamA : activeVeto.teamB} →{' '}
                        {activeVeto.currentAction} MAP
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 font-mono-num text-lg font-bold text-amber-300">
                      <Timer className="h-4 w-4" />
                      00:{String(remainingSec).padStart(2, '0')}
                    </div>
                  </div>
                ) : (
                  <div className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/50 bg-emerald-500/15 px-4 py-2 text-sm font-bold text-emerald-300">
                    <CheckCircle2 className="h-5 w-5" />
                    Series Map Pool Locked!
                  </div>
                )}
              </div>

              {/* Interactive Map Cards Grid */}
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {activeVeto.mapPool.map((mapName) => {
                  const isBanned = activeVeto.bannedMaps.includes(mapName);
                  const pickedObj = activeVeto.pickedMaps.find((p) => p.mapName === mapName);
                  const isAvailable = activeVeto.remainingMaps.includes(mapName) && activeVeto.status === 'ACTIVE';
                  const style = getMapStyle(mapName);

                  return (
                    <button
                      key={mapName}
                      disabled={!isAvailable}
                      onClick={() => handleVetoClick(mapName)}
                      className={`group relative overflow-hidden rounded-xl border p-4 text-left transition ${
                        isBanned
                          ? 'cursor-not-allowed border-rose-900/60 bg-slate-950/80 opacity-55'
                          : pickedObj
                          ? pickedObj.pickedBy === 'DECIDER'
                            ? 'border-amber-400/80 bg-amber-950/25 ring-1 ring-amber-400/40'
                            : 'border-emerald-400/70 bg-emerald-950/25 ring-1 ring-emerald-400/30'
                          : 'border-slate-700 bg-slate-900/90 hover:-translate-y-0.5 hover:border-amber-400'
                      }`}
                    >
                      {/* Stylized Mini Tactical SVG Layout */}
                      <svg viewBox="0 0 180 68" className="mb-3 h-16 w-full rounded-lg bg-slate-950/90 p-1">
                        <rect x="6" y="6" width="168" height="56" rx="6" fill="none" stroke="#1e293b" strokeWidth="1.5" />
                        <path
                          d="M22 34 L62 18 L118 50 L158 34"
                          fill="none"
                          stroke={style.accent}
                          strokeOpacity="0.45"
                          strokeWidth="2"
                          strokeDasharray="4 3"
                        />
                        <circle cx="90" cy="34" r="11" fill={style.accent} fillOpacity="0.18" stroke={style.accent} strokeWidth="1.5" />
                        <rect x="18" y="26" width="14" height="16" rx="3" fill="#06b6d4" fillOpacity="0.35" />
                        <rect x="148" y="26" width="14" height="16" rx="3" fill="#f43f5e" fillOpacity="0.35" />
                      </svg>

                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{style.mode}</div>
                          <div className={`text-sm font-bold ${isBanned ? 'text-slate-500 line-through' : 'text-white'}`}>
                            {mapName}
                          </div>
                        </div>
                        {isBanned && (
                          <span className="inline-flex items-center gap-1 rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-bold text-rose-300">
                            <Ban className="h-3 w-3" />
                            BANNED
                          </span>
                        )}
                        {pickedObj && (
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              pickedObj.pickedBy === 'DECIDER'
                                ? 'bg-amber-500/25 text-amber-300'
                                : 'bg-emerald-500/25 text-emerald-300'
                            }`}
                          >
                            {pickedObj.pickedBy === 'DECIDER' ? 'DECIDER' : `PICK ${pickedObj.pickedBy}`}
                          </span>
                        )}
                      </div>

                      {isAvailable && (
                        <div className="mt-2.5 text-[11px] font-semibold text-amber-300 opacity-80 group-hover:opacity-100">
                          Click to {activeVeto.currentAction} for Team {activeVeto.currentTurnTeam} →
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Final Map Rotation + Audit Log */}
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
                  <div className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                    Locked Series Rotation ({activeVeto.pickedMaps.length})
                  </div>
                  {activeVeto.pickedMaps.length === 0 ? (
                    <p className="mt-2 text-xs text-slate-500">No maps picked yet. Continue ban/pick sequence above.</p>
                  ) : (
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      {activeVeto.pickedMaps.map((p, idx) => (
                        <div
                          key={p.mapName}
                          className="rounded-lg border border-emerald-500/35 bg-emerald-950/25 px-3 py-2 text-xs"
                        >
                          <div className="font-mono-num text-[10px] text-emerald-400">
                            MAP {idx + 1} · {p.pickedBy === 'DECIDER' ? 'DECIDER' : `TEAM ${p.pickedBy} PICK`}
                          </div>
                          <div className="font-bold text-white">{p.mapName}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-400">Veto Audit Log</div>
                  <div className="mt-2 max-h-32 space-y-1.5 overflow-y-auto text-xs">
                    {activeVeto.logs.length === 0 ? (
                      <div className="text-slate-500">Waiting for Team A first ban...</div>
                    ) : (
                      activeVeto.logs.map((l) => (
                        <div key={l.stepIndex} className="flex items-center justify-between text-[11px]">
                          <span>
                            <span className="font-mono-num text-slate-500">#{l.stepIndex + 1}</span>{' '}
                            <span className="font-semibold text-white">
                              {l.team === 'A' ? activeVeto.teamA : l.team === 'B' ? activeVeto.teamB : 'SYSTEM'}
                            </span>{' '}
                            <span
                              className={
                                l.action === 'BAN'
                                  ? 'font-bold text-rose-400'
                                  : l.action === 'PICK'
                                  ? 'font-bold text-emerald-400'
                                  : 'font-bold text-amber-300'
                              }
                            >
                              {l.action}
                            </span>{' '}
                            {l.mapName}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Report Match Score Modal */}
      {scoreModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="merit-card w-full max-w-md rounded-2xl p-6">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-white">Report Match Result — {scoreModal.match.label}</h3>
              <button onClick={() => setScoreModal(null)} className="text-slate-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Reporting automatically advances the winner, updates lower bracket (if Double-Elim), and recalculates Glicko-2 ratings.
            </p>
            <form onSubmit={handleReportScore} className="mt-4 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="rounded-xl border border-cyan-500/30 bg-cyan-950/20 p-3">
                  <div className="text-xs font-bold text-cyan-300">{teamName(scoreModal.cup, scoreModal.match.teamAId)}</div>
                  <input
                    type="number"
                    min={0}
                    max={5}
                    value={scoreA}
                    onChange={(e) => setScoreA(Number(e.target.value))}
                    className="font-mono-num mt-2 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-lg font-bold text-white"
                  />
                </div>
                <div className="rounded-xl border border-rose-500/30 bg-rose-950/20 p-3">
                  <div className="text-xs font-bold text-rose-300">{teamName(scoreModal.cup, scoreModal.match.teamBId)}</div>
                  <input
                    type="number"
                    min={0}
                    max={5}
                    value={scoreB}
                    onChange={(e) => setScoreB(Number(e.target.value))}
                    className="font-mono-num mt-2 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-lg font-bold text-white"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setScoreModal(null)}
                  className="rounded-lg border border-slate-700 px-4 py-2 text-xs text-slate-300"
                >
                  Cancel
                </button>
                <button type="submit" className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950">
                  Lock Score &amp; Update Glicko-2
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create Cup Modal */}
      {showCreateCup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="merit-card w-full max-w-md rounded-2xl p-6">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-white">Create 8-Team Weekend Cup</h3>
              <button onClick={() => setShowCreateCup(false)} className="text-slate-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleCreateCup} className="mt-4 space-y-3">
              <div>
                <label className="text-xs font-semibold text-slate-300">Tournament Name</label>
                <input
                  required
                  value={newCup.name}
                  onChange={(e) => setNewCup({ ...newCup, name: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-300">Game</label>
                  <select
                    value={newCup.game}
                    onChange={(e) => setNewCup({ ...newCup, game: e.target.value as GameTitle })}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  >
                    <option value="OW2">OW2</option>
                    <option value="Valorant">Valorant</option>
                    <option value="Marvel Rivals">Marvel Rivals</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-300">Format</label>
                  <select
                    value={newCup.format}
                    onChange={(e) => setNewCup({ ...newCup, format: e.target.value as 'SINGLE_ELIM' | 'DOUBLE_ELIM' })}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  >
                    <option value="DOUBLE_ELIM">Double Elimination</option>
                    <option value="SINGLE_ELIM">Single Elimination</option>
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateCup(false)}
                  className="rounded-lg border border-slate-700 px-4 py-2 text-xs text-slate-300"
                >
                  Cancel
                </button>
                <button type="submit" className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950">
                  Generate 8-Team Bracket
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create Veto Modal */}
      {showCreateVeto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="merit-card w-full max-w-md rounded-2xl p-6">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-white">Open Live Map-Veto Room</h3>
              <button onClick={() => setShowCreateVeto(false)} className="text-slate-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleCreateVeto} className="mt-4 space-y-3">
              <div>
                <label className="text-xs font-semibold text-slate-300">Match Title</label>
                <input
                  required
                  value={newVeto.title}
                  onChange={(e) => setNewVeto({ ...newVeto, title: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-300">Game</label>
                  <select
                    value={newVeto.game}
                    onChange={(e) => setNewVeto({ ...newVeto, game: e.target.value as GameTitle })}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  >
                    <option value="OW2">OW2</option>
                    <option value="Valorant">Valorant</option>
                    <option value="Marvel Rivals">Marvel Rivals</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-300">Series Format</label>
                  <select
                    value={newVeto.format}
                    onChange={(e) => setNewVeto({ ...newVeto, format: e.target.value as 'BO1' | 'BO3' })}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  >
                    <option value="BO3">Best of 3</option>
                    <option value="BO1">Best of 1</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-300">Team A</label>
                  <input
                    required
                    value={newVeto.teamA}
                    onChange={(e) => setNewVeto({ ...newVeto, teamA: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-300">Team B</label>
                  <input
                    required
                    value={newVeto.teamB}
                    onChange={(e) => setNewVeto({ ...newVeto, teamB: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateVeto(false)}
                  className="rounded-lg border border-slate-700 px-4 py-2 text-xs text-slate-300"
                >
                  Cancel
                </button>
                <button type="submit" className="rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950">
                  Launch Veto Room
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

const MatchCard: React.FC<{
  cup: Tournament;
  match: TournamentMatch;
  teamName: (cup: Tournament, id: string | null) => string;
  onReport: () => void;
}> = ({ cup, match, teamName, onReport }) => {
  const isWinA = match.winnerId !== null && match.winnerId === match.teamAId;
  const isWinB = match.winnerId !== null && match.winnerId === match.teamBId;

  return (
    <div
      className={`rounded-xl border p-3 text-xs ${
        match.bracket === 'GRAND_FINAL'
          ? 'border-amber-400/60 bg-amber-950/20'
          : match.status === 'READY'
          ? 'border-emerald-500/40 bg-slate-900/95'
          : 'border-slate-800 bg-slate-950/70'
      }`}
    >
      <div className="mb-2 flex items-center justify-between text-[10px]">
        <span className="font-bold uppercase tracking-wider text-slate-400">{match.label}</span>
        <span
          className={`rounded px-1.5 py-0.5 font-bold ${
            match.status === 'COMPLETED'
              ? 'bg-slate-800 text-slate-400'
              : match.status === 'READY'
              ? 'bg-emerald-500/20 text-emerald-300'
              : 'bg-slate-900 text-slate-500'
          }`}
        >
          {match.status}
        </span>
      </div>

      <div className="space-y-1">
        <div
          className={`flex items-center justify-between rounded px-2 py-1 ${
            isWinA ? 'bg-emerald-500/15 font-bold text-emerald-200' : 'bg-slate-900/80 text-slate-200'
          }`}
        >
          <span className="truncate">{teamName(cup, match.teamAId)}</span>
          <span className="font-mono-num ml-2 font-bold">{match.status === 'PENDING' ? '-' : match.scoreA}</span>
        </div>
        <div
          className={`flex items-center justify-between rounded px-2 py-1 ${
            isWinB ? 'bg-emerald-500/15 font-bold text-emerald-200' : 'bg-slate-900/80 text-slate-200'
          }`}
        >
          <span className="truncate">{teamName(cup, match.teamBId)}</span>
          <span className="font-mono-num ml-2 font-bold">{match.status === 'PENDING' ? '-' : match.scoreB}</span>
        </div>
      </div>

      {match.status === 'READY' && (
        <button
          onClick={onReport}
          className="mt-2.5 w-full rounded-lg bg-emerald-500/20 py-1.5 text-[11px] font-bold text-emerald-300 transition hover:bg-emerald-500 hover:text-slate-950"
        >
          Report Score
        </button>
      )}
    </div>
  );
};
