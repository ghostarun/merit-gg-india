import React, { useEffect, useState } from 'react';
import {
  Scale,
  Users,
  Shuffle,
  Trophy,
  Flame,
  Plus,
  Check,
  Sparkles,
  History,
  X,
  Download,
  IdCard,
} from 'lucide-react';
import { api } from '../api';
import type { GameTitle, LadderEntry, PlayerRole, PugHistoryRecord, PugSolveResult, PugSplitOption, TryoutPublicView } from '../types';
import { profileFromLadder, type MeritCardProfile } from './MeritCardModal';

interface Props {
  activeGame: GameTitle;
  refreshTick: number;
  onNotify: (msg: string, tone?: 'success' | 'info' | 'error') => void;
  onOpenMeritCard: (profile: MeritCardProfile) => void;
}

const DEFAULT_MAPS: Record<GameTitle, string[]> = {
  OW2: ["King's Row", 'Ilios', 'Lijiang Tower', 'Dorado', 'Route 66', 'Oasis'],
  Valorant: ['Ascent', 'Bind', 'Haven', 'Split', 'Lotus', 'Sunset'],
  'Marvel Rivals': ['Tokyo 2099: Shin-Shibuya', 'Yggsgard: Royal Palace', "Wakanda: Birnin T'Challa", 'Midtown'],
};

const ROLE_BADGE: Record<PlayerRole, string> = {
  Tank: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  DPS: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  Support: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  Flex: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
};

export const LadderPugModule: React.FC<Props> = ({ activeGame, refreshTick, onNotify, onOpenMeritCard }) => {
  const [ladder, setLadder] = useState<LadderEntry[]>([]);
  const [revealedTryouts, setRevealedTryouts] = useState<TryoutPublicView[]>([]);
  const [history, setHistory] = useState<PugHistoryRecord[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [solveResult, setSolveResult] = useState<PugSolveResult | null>(null);
  const [activeSplitIdx, setActiveSplitIdx] = useState(0);
  const [selectedMap, setSelectedMap] = useState(DEFAULT_MAPS[activeGame][0]);
  const [solving, setSolving] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [showAddPlayer, setShowAddPlayer] = useState(false);
  const [newPlayer, setNewPlayer] = useState({
    handle: '',
    city: 'Chennai',
    primaryRole: 'Flex' as PlayerRole,
    secondaryRole: 'DPS' as PlayerRole,
    heroPoolText: 'Tracer, Genji, Ana',
  });

  const loadData = async () => {
    try {
      const [ladRes, histRes, tryRes] = await Promise.all([
        api.getLadder(activeGame),
        api.getPugHistory(activeGame),
        api.getTryouts(activeGame),
      ]);
      setLadder(ladRes.entries);
      setHistory(histRes.history);
      setRevealedTryouts(tryRes.tryouts.filter((t) => t.isRevealed && t.revealedIdentity));
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  const openPlayerMeritCard = (entry: LadderEntry) => {
    const matched = revealedTryouts.find(
      (t) => t.revealedIdentity?.playerHandle.toLowerCase() === entry.handle.toLowerCase()
    );
    onOpenMeritCard(profileFromLadder(entry, matched ?? null));
  };

  const handleExportCsv = () => {
    const url = `/api/export/ladder.csv?game=${encodeURIComponent(activeGame)}`;
    const a = document.createElement('a');
    a.href = url;
    a.download = `merit-gg-ladder-${activeGame.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`;
    a.click();
    onNotify(`Downloading ${activeGame} Glicko-2 Ladder CSV export...`, 'success');
  };

  useEffect(() => {
    setSelectedIds([]);
    setSolveResult(null);
    setSelectedMap(DEFAULT_MAPS[activeGame][0]);
    loadData();
  }, [activeGame, refreshTick]);

  const togglePlayer = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : prev.length < 12 ? [...prev, id] : prev));
  };

  const autoPickLobby = (count: 10 | 12) => {
    // Pick a realistic role-diverse lobby from top players
    const tanks = ladder.filter((p) => p.primaryRole === 'Tank');
    const dps = ladder.filter((p) => p.primaryRole === 'DPS');
    const supports = ladder.filter((p) => p.primaryRole === 'Support');
    const flex = ladder.filter((p) => p.primaryRole === 'Flex');

    const picked: string[] = [];
    const wantTanks = count === 12 ? 4 : 2;
    const wantDps = 4;
    const wantSup = 4;

    const pushFrom = (arr: LadderEntry[], n: number) => {
      for (const p of arr) {
        if (picked.length >= count || n <= 0) break;
        if (!picked.includes(p.playerId)) {
          picked.push(p.playerId);
          n -= 1;
        }
      }
    };

    pushFrom(tanks, wantTanks);
    pushFrom(dps, wantDps);
    pushFrom(supports, wantSup);
    pushFrom(flex, count - picked.length);
    pushFrom(ladder, count - picked.length);

    setSelectedIds(picked.slice(0, count));
    setSolveResult(null);
  };

  const runSolver = async () => {
    if (selectedIds.length < 4 || selectedIds.length % 2 !== 0) {
      onNotify('Select an even number of players (recommended: 10 for 5v5, 12 for 6v6).', 'error');
      return;
    }
    setSolving(true);
    try {
      const res = await api.solvePug(activeGame, selectedIds);
      setSolveResult(res);
      setActiveSplitIdx(0);
      onNotify(
        `Evaluated ${res.evaluatedSplits} splits — optimal Δ ${res.bestSplit.ratingDelta} Glicko-2 (Fairness ${res.bestSplit.fairnessIndex}%).`,
        'success'
      );
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setSolving(false);
    }
  };

  const allSplits: PugSplitOption[] = solveResult ? [solveResult.bestSplit, ...solveResult.alternatives] : [];
  const activeSplit = allSplits[activeSplitIdx] ?? null;

  const commitResult = async (winner: 'A' | 'B') => {
    if (!activeSplit) return;
    setCommitting(true);
    try {
      const res = await api.commitPug({
        game: activeGame,
        mapName: selectedMap,
        teamAIds: activeSplit.teamA.map((p) => p.playerId),
        teamBIds: activeSplit.teamB.map((p) => p.playerId),
        winner,
      });
      setLadder(res.ladder);
      const histRes = await api.getPugHistory(activeGame);
      setHistory(histRes.history);
      onNotify(`Team ${winner} victory logged on ${selectedMap}! Glicko-2 ratings updated live.`, 'success');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setCommitting(false);
    }
  };

  const handleAddPlayer = async (e: React.FormEvent) => {
    e.preventDefault();
    const heroPool = newPlayer.heroPoolText
      .split(',')
      .map((h) => h.trim())
      .filter(Boolean);
    try {
      await api.createPlayer({
        handle: newPlayer.handle,
        city: newPlayer.city,
        primaryRole: newPlayer.primaryRole,
        secondaryRole: newPlayer.secondaryRole,
        heroPool: heroPool.length > 0 ? heroPool : ['Flex'],
      });
      setShowAddPlayer(false);
      setNewPlayer({ handle: '', city: 'Chennai', primaryRole: 'Flex', secondaryRole: 'DPS', heroPoolText: 'Tracer, Ana' });
      onNotify('Player registered at Glicko-2 calibration rating 1500 ± 350.', 'success');
      await loadData();
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-2xl font-bold text-white">
            <Scale className="h-6 w-6 text-cyan-400" />
            Glicko-2 Merit Ladder &amp; Balanced PUG Maker
          </h2>
          <p className="text-xs text-slate-400">
            Authentic Mark Glickman Glicko-2 engine (Rating ± RD + Volatility) for{' '}
            <span className="font-semibold text-amber-300">{activeGame}</span>. Check 10 or 12 players below to solve the mathematically fairest lobby split.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/20"
          >
            <Download className="h-4 w-4" />
            Export Ladder CSV
          </button>
          <button
            onClick={() => setShowAddPlayer(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-600 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-white hover:border-cyan-400"
          >
            <Plus className="h-4 w-4" />
            Register Grinder
          </button>
        </div>
      </div>

      {/* 1-Click Balanced PUG Matchmaker Dock */}
      <div className="merit-card rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-cyan-500/20 text-cyan-300">
                <Shuffle className="h-4 w-4" />
              </span>
              <h3 className="text-lg font-bold text-white">1-Click Combinatorial PUG Team-Maker</h3>
              <span className="font-mono-num rounded-full border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-0.5 text-xs font-semibold text-cyan-300">
                {selectedIds.length} Selected
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-400">
              Evaluates every exact team combination to minimize Glicko-2 delta, balance Tank/DPS/Support roles, and equalize top-carry spread.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => autoPickLobby(10)}
              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-cyan-400"
            >
              Auto-Pick 10 (5v5)
            </button>
            <button
              onClick={() => autoPickLobby(12)}
              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-amber-400"
            >
              Auto-Pick 12 (6v6)
            </button>
            {selectedIds.length > 0 && (
              <button
                onClick={() => {
                  setSelectedIds([]);
                  setSolveResult(null);
                }}
                className="rounded-lg border border-slate-800 px-2.5 py-1.5 text-xs text-slate-400 hover:text-white"
              >
                Clear
              </button>
            )}
            <button
              onClick={runSolver}
              disabled={solving || selectedIds.length < 4 || selectedIds.length % 2 !== 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-4 py-2 text-xs font-bold text-slate-950 shadow-lg shadow-cyan-500/20 transition hover:bg-cyan-400 disabled:opacity-40"
            >
              <Sparkles className="h-4 w-4" />
              {solving ? 'Solving...' : 'Solve Optimal Split'}
            </button>
          </div>
        </div>

        {/* Solved Split Arena */}
        {activeSplit && solveResult && (
          <div className="mt-5 space-y-4 border-t border-slate-800 pt-5">
            {/* Fairness Metrics & Alternative Switcher */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {allSplits.map((_, idx) => (
                  <button
                    key={idx}
                    onClick={() => setActiveSplitIdx(idx)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                      activeSplitIdx === idx
                        ? 'bg-amber-500 text-slate-950'
                        : 'border border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    {idx === 0 ? '★ Optimal #1' : `Alt #${idx + 1}`}
                  </button>
                ))}
                <span className="font-mono-num text-[11px] text-slate-400">
                  ({solveResult.evaluatedSplits} exact splits analyzed)
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 font-mono-num font-bold text-emerald-300">
                  Fairness: {activeSplit.fairnessIndex}%
                </span>
                <span className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 font-mono-num text-slate-200">
                  Δ {activeSplit.ratingDelta.toFixed(1)} SR
                </span>
                <span className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 font-mono-num text-slate-200">
                  Role Fit: {activeSplit.roleScore}%
                </span>
              </div>
            </div>

            {/* Win Probability Bar */}
            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs font-bold">
                <span className="font-mono-num text-cyan-300">
                  TEAM A · {(activeSplit.winProbA * 100).toFixed(1)}% WIN PROB (AVG {Math.round(activeSplit.avgRatingA)})
                </span>
                <span className="font-mono-num text-rose-300">
                  (AVG {Math.round(activeSplit.avgRatingB)}) {(activeSplit.winProbB * 100).toFixed(1)}% · TEAM B
                </span>
              </div>
              <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-900 ring-1 ring-slate-700">
                <div
                  className="bg-gradient-to-r from-cyan-500 to-sky-400 transition-all duration-300"
                  style={{ width: `${Math.round(activeSplit.winProbA * 100)}%` }}
                />
                <div
                  className="bg-gradient-to-r from-rose-500 to-pink-500 transition-all duration-300"
                  style={{ width: `${Math.round(activeSplit.winProbB * 100)}%` }}
                />
              </div>
            </div>

            {/* Team A vs Team B Columns */}
            <div className="grid gap-4 md:grid-cols-2">
              {[
                { label: 'TEAM A (DEFEND / BLUE)', team: activeSplit.teamA, cov: activeSplit.roleCoverageA, tone: 'cyan' },
                { label: 'TEAM B (ATTACK / RED)', team: activeSplit.teamB, cov: activeSplit.roleCoverageB, tone: 'rose' },
              ].map((side) => (
                <div
                  key={side.label}
                  className={`rounded-xl border p-4 ${
                    side.tone === 'cyan'
                      ? 'border-cyan-500/35 bg-cyan-950/15'
                      : 'border-rose-500/35 bg-rose-950/15'
                  }`}
                >
                  <div className="mb-3 flex items-center justify-between">
                    <span
                      className={`text-xs font-bold tracking-wider ${
                        side.tone === 'cyan' ? 'text-cyan-300' : 'text-rose-300'
                      }`}
                    >
                      {side.label}
                    </span>
                    <div className="font-mono-num flex gap-1.5 text-[10px] text-slate-300">
                      <span>T:{side.cov.Tank}</span>
                      <span>D:{side.cov.DPS}</span>
                      <span>S:{side.cov.Support}</span>
                      {side.cov.Flex > 0 && <span>F:{side.cov.Flex}</span>}
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    {side.team.map((p) => (
                      <div
                        key={p.playerId}
                        className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-slate-950/70 px-3 py-2 text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${ROLE_BADGE[p.primaryRole]}`}>
                            {p.primaryRole}
                          </span>
                          <span className="font-semibold text-white">{p.handle}</span>
                          <span className="text-[11px] text-slate-500">{p.city}</span>
                        </div>
                        <span className="font-mono-num font-bold text-slate-200">{Math.round(p.rating)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            {/* Record PUG Match Result Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/80 px-4 py-3">
              <div className="flex items-center gap-2 text-xs">
                <span className="font-semibold text-slate-300">Map Played:</span>
                <select
                  value={selectedMap}
                  onChange={(e) => setSelectedMap(e.target.value)}
                  className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                >
                  {DEFAULT_MAPS[activeGame].map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2">
                <button
                  disabled={committing}
                  onClick={() => commitResult('A')}
                  className="rounded-lg bg-cyan-500 px-3.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
                >
                  Log Team A Win (+Glicko-2)
                </button>
                <button
                  disabled={committing}
                  onClick={() => commitResult('B')}
                  className="rounded-lg bg-rose-500 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-rose-400 disabled:opacity-50"
                >
                  Log Team B Win (+Glicko-2)
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Leaderboard Table + Recent PUG Ledger */}
      <div className="grid gap-5 xl:grid-cols-12">
        <div className="merit-card overflow-hidden rounded-2xl xl:col-span-8">
          <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
            <div className="flex items-center gap-2">
              <Trophy className="h-4 w-4 text-amber-400" />
              <h3 className="text-base font-bold text-white">{activeGame} Live Merit Standings</h3>
            </div>
            <span className="text-xs text-slate-400">Check rows for PUG · Click player or Card for PNG</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-slate-950/60 text-[10px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-4 py-3">PUG</th>
                  <th className="px-2 py-3">#</th>
                  <th className="px-3 py-3">Player</th>
                  <th className="px-3 py-3">Role</th>
                  <th className="px-3 py-3">Glicko-2 (RD)</th>
                  <th className="px-3 py-3">W-L / Win%</th>
                  <th className="px-3 py-3">Tier</th>
                  <th className="px-3 py-3 text-right">Card</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {ladder.map((p) => {
                  const checked = selectedIds.includes(p.playerId);
                  return (
                    <tr
                      key={p.playerId}
                      onClick={() => togglePlayer(p.playerId)}
                      className={`cursor-pointer transition ${
                        checked ? 'bg-cyan-500/10' : 'hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="px-4 py-2.5">
                        <span
                          className={`inline-flex h-4 w-4 items-center justify-center rounded border ${
                            checked
                              ? 'border-cyan-400 bg-cyan-400 text-slate-950'
                              : 'border-slate-600 bg-slate-900'
                          }`}
                        >
                          {checked && <Check className="h-3 w-3 stroke-[3]" />}
                        </span>
                      </td>
                      <td className="font-mono-num px-2 py-2.5 font-bold text-slate-400">#{p.meritRank}</td>
                      <td className="px-3 py-2.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openPlayerMeritCard(p);
                          }}
                          className="group text-left"
                          title={`Generate 800×460 PNG Merit Card for ${p.handle}`}
                        >
                          <div className="flex items-center gap-1.5 font-semibold text-white group-hover:text-amber-300">
                            {p.handle}
                            {p.streak >= 3 && (
                              <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1 text-[10px] text-amber-300">
                                <Flame className="h-3 w-3" />
                                {p.streak}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400">{p.city}</div>
                        </button>
                      </td>
                      <td className="px-3 py-2.5">
                        <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${ROLE_BADGE[p.primaryRole]}`}>
                          {p.primaryRole}
                        </span>
                      </td>
                      <td className="font-mono-num px-3 py-2.5">
                        <span className="text-sm font-bold text-cyan-300">{Math.round(p.rating)}</span>
                        <span className="ml-1 text-[11px] text-slate-500">±{Math.round(p.rd)}</span>
                      </td>
                      <td className="font-mono-num px-3 py-2.5 text-slate-300">
                        {p.wins}W-{p.losses}L <span className="text-slate-500">({p.winRate}%)</span>
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                          {p.tier}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openPlayerMeritCard(p);
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-amber-500/35 bg-amber-500/10 px-2 py-1 text-[10px] font-bold text-amber-300 transition hover:bg-amber-500 hover:text-slate-950"
                          title={`Render PNG Merit Card for ${p.handle}`}
                        >
                          <IdCard className="h-3 w-3" />
                          PNG
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Recent PUG Match Ledger */}
        <div className="merit-card rounded-2xl p-5 xl:col-span-4">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-amber-400" />
            <h3 className="text-base font-bold text-white">Recent PUG Glicko-2 Ledger</h3>
          </div>
          <div className="mt-4 space-y-3">
            {history.length === 0 ? (
              <p className="text-xs text-slate-500">No PUG matches logged for {activeGame} yet.</p>
            ) : (
              history.map((m) => (
                <div key={m.id} className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white">{m.mapName}</span>
                    <span
                      className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                        m.winner === 'A' ? 'bg-cyan-500/20 text-cyan-300' : 'bg-rose-500/20 text-rose-300'
                      }`}
                    >
                      TEAM {m.winner} WON
                    </span>
                  </div>
                  <div className="font-mono-num mt-1 text-[10px] text-slate-400">
                    Pre-match Prob A: {(m.winProbA * 100).toFixed(1)}% · Δ {m.ratingDeltaPreMatch.toFixed(1)} SR
                  </div>
                  <div className="mt-2.5 grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <div className="text-[10px] font-bold text-cyan-400">Team A</div>
                      {m.teamA.map((p) => (
                        <div key={p.playerId} className="flex justify-between text-[11px]">
                          <span className="truncate text-slate-300">{p.handle}</span>
                          <span className={`font-mono-num ${p.ratingDelta >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                            {p.ratingDelta >= 0 ? '+' : ''}
                            {Math.round(p.ratingDelta)}
                          </span>
                        </div>
                      ))}
                    </div>
                    <div className="space-y-1">
                      <div className="text-[10px] font-bold text-rose-400">Team B</div>
                      {m.teamB.map((p) => (
                        <div key={p.playerId} className="flex justify-between text-[11px]">
                          <span className="truncate text-slate-300">{p.handle}</span>
                          <span className={`font-mono-num ${p.ratingDelta >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                            {p.ratingDelta >= 0 ? '+' : ''}
                            {Math.round(p.ratingDelta)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Add Player Modal */}
      {showAddPlayer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="merit-card w-full max-w-md rounded-2xl p-6">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-lg font-bold text-white">
                <Users className="h-5 w-5 text-cyan-400" />
                Register Player on Merit Ladder
              </h3>
              <button onClick={() => setShowAddPlayer(false)} className="text-slate-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleAddPlayer} className="mt-4 space-y-3">
              <div>
                <label className="text-xs font-semibold text-slate-300">In-Game Handle</label>
                <input
                  required
                  value={newPlayer.handle}
                  onChange={(e) => setNewPlayer({ ...newPlayer, handle: e.target.value })}
                  placeholder="e.g. VelacheryWinston"
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-300">City</label>
                <input
                  required
                  value={newPlayer.city}
                  onChange={(e) => setNewPlayer({ ...newPlayer, city: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-300">Primary Role</label>
                  <select
                    value={newPlayer.primaryRole}
                    onChange={(e) => setNewPlayer({ ...newPlayer, primaryRole: e.target.value as PlayerRole })}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  >
                    <option value="Tank">Tank</option>
                    <option value="DPS">DPS</option>
                    <option value="Support">Support</option>
                    <option value="Flex">Flex</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-300">Secondary Role</label>
                  <select
                    value={newPlayer.secondaryRole}
                    onChange={(e) => setNewPlayer({ ...newPlayer, secondaryRole: e.target.value as PlayerRole })}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  >
                    <option value="Flex">Flex</option>
                    <option value="Tank">Tank</option>
                    <option value="DPS">DPS</option>
                    <option value="Support">Support</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-300">Hero / Agent Pool</label>
                <input
                  value={newPlayer.heroPoolText}
                  onChange={(e) => setNewPlayer({ ...newPlayer, heroPoolText: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddPlayer(false)}
                  className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300"
                >
                  Cancel
                </button>
                <button type="submit" className="rounded-lg bg-cyan-500 px-4 py-2 text-xs font-bold text-slate-950">
                  Add to Ladder
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
