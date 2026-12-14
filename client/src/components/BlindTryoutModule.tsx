import React, { useEffect, useState } from 'react';
import {
  EyeOff,
  Lock,
  Unlock,
  Plus,
  ExternalLink,
  CheckCircle2,
  ShieldAlert,
  Sparkles,
  UserCheck,
  Clock,
  X,
  Download,
  IdCard,
} from 'lucide-react';
import { api } from '../api';
import type { GameTitle, LadderEntry, PlayerRole, RubricScores, TryoutPublicView } from '../types';
import { profileFromRevealedTryout, type MeritCardProfile } from './MeritCardModal';

interface Props {
  activeGame: GameTitle;
  refreshTick: number;
  onNotify: (msg: string, tone?: 'success' | 'info' | 'error') => void;
  onOpenMeritCard: (profile: MeritCardProfile) => void;
}

const RUBRIC_AXES: Array<{ key: keyof RubricScores; label: string; weight: string; hint: string }> = [
  { key: 'mechanics', label: 'Mechanics & Aim', weight: '25%', hint: 'Tracking, crosshair placement, movement techs, duels' },
  { key: 'positioning', label: 'Positioning & Staging', weight: '20%', hint: 'High ground, off-angles, cover discipline, sightlines' },
  { key: 'commsTiming', label: 'Comms & Engage Timing', weight: '20%', hint: 'Countdown sync, target calling, trade timing' },
  { key: 'ultEconomy', label: 'Ult Economy', weight: '15%', hint: 'Ult tracking, combo discipline, zero dry-ult throws' },
  { key: 'adaptability', label: 'Adaptability & Swaps', weight: '20%', hint: 'Counter-swaps, mid-round pivots, composure under pressure' },
];

function computeLiveWeighted(scores: RubricScores): number {
  const w =
    scores.mechanics * 0.25 +
    scores.positioning * 0.2 +
    scores.commsTiming * 0.2 +
    scores.ultEconomy * 0.15 +
    scores.adaptability * 0.2;
  return Math.round(w * 100) / 10;
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/**
 * MG-02 XSS Defense-in-Depth:
 * Permits ONLY explicit http:// or https:// URLs before rendering into <a href>.
 * Blocks javascript:, data:, vbscript:, file:, and malformed URIs.
 */
function getSafeHttpUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export const BlindTryoutModule: React.FC<Props> = ({ activeGame, refreshTick, onNotify, onOpenMeritCard }) => {
  const [tryouts, setTryouts] = useState<TryoutPublicView[]>([]);
  const [ladderByGame, setLadderByGame] = useState<Partial<Record<GameTitle, LadderEntry[]>>>({});
  const [filterAllGames, setFilterAllGames] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [justUnlockedBanner, setJustUnlockedBanner] = useState<TryoutPublicView | null>(null);

  // Rubric Review Form
  const [reviewerAlias, setReviewerAlias] = useState('Coach_Tarun');
  const [scores, setScores] = useState<RubricScores>({
    mechanics: 8.5,
    positioning: 8.5,
    commsTiming: 8.0,
    ultEconomy: 8.0,
    adaptability: 8.5,
  });
  const [summary, setSummary] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  // New VOD Submission Form
  const [newForm, setNewForm] = useState({
    playerHandle: '',
    city: 'Chennai',
    isNri: false,
    pastOrgs: 'Independent',
    discordTag: '',
    game: activeGame as GameTitle,
    role: 'Tank' as PlayerRole,
    heroPoolText: 'Wrecking Ball, Winston, D.Va',
    vodUrl: 'https://youtu.be/merit-vod-scrim-demo',
    vodTitle: 'Scrim Block POV — Ranked / PUG Full Map',
    durationSec: 720,
  });

  const loadTryouts = async () => {
    setLoading(true);
    try {
      const [res, ow2Lad, valLad, mrLad] = await Promise.all([
        api.getTryouts(filterAllGames ? undefined : activeGame),
        api.getLadder('OW2'),
        api.getLadder('Valorant'),
        api.getLadder('Marvel Rivals'),
      ]);
      setTryouts(res.tryouts);
      setLadderByGame({ OW2: ow2Lad.entries, Valorant: valLad.entries, 'Marvel Rivals': mrLad.entries });
      if (!selectedId && res.tryouts.length > 0) {
        // Auto-select TR-409 if present for best demo experience
        const demo = res.tryouts.find((t) => t.candidateCode === 'TR-409') ?? res.tryouts[0];
        setSelectedId(demo.id);
      } else if (selectedId && !res.tryouts.some((t) => t.id === selectedId) && res.tryouts.length > 0) {
        setSelectedId(res.tryouts[0].id);
      }
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  };

  const openTryoutMeritCard = (tryout: TryoutPublicView) => {
    if (!tryout.isRevealed || !tryout.revealedIdentity) {
      onNotify('Candidate is still BLIND LOCKED. Lock 3 reviews to generate their Merit Card.', 'error');
      return;
    }
    const ladderEntries = ladderByGame[tryout.game] ?? [];
    const matched = ladderEntries.find(
      (e) => e.handle.toLowerCase() === tryout.revealedIdentity!.playerHandle.toLowerCase()
    );
    const profile = profileFromRevealedTryout(tryout, matched ?? null);
    if (profile) onOpenMeritCard(profile);
  };

  const handleExportTryoutsJson = () => {
    const url = filterAllGames
      ? '/api/export/tryouts.json'
      : `/api/export/tryouts.json?game=${encodeURIComponent(activeGame)}`;
    const a = document.createElement('a');
    a.href = url;
    a.download = filterAllGames
      ? 'merit-gg-tryouts-all.json'
      : `merit-gg-tryouts-${activeGame.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
    a.click();
    onNotify('Exporting Blind Tryouts JSON (locked candidate identities strictly redacted)...', 'success');
  };

  useEffect(() => {
    loadTryouts();
  }, [activeGame, filterAllGames, refreshTick]);

  useEffect(() => {
    setNewForm((f) => ({ ...f, game: activeGame }));
  }, [activeGame]);

  const selected = tryouts.find((t) => t.id === selectedId) ?? null;

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    if (!summary.trim() || summary.trim().length < 5) {
      onNotify('Add a brief coaching rationale (at least 5 characters) before locking your grade.', 'error');
      return;
    }

    setSubmittingReview(true);
    try {
      const res = await api.submitReview(selected.id, {
        reviewerAlias,
        ...scores,
        summary,
      });
      setSummary('');
      if (res.justUnlocked) {
        setJustUnlockedBanner(res.tryout);
        onNotify(
          `MERIT REVEAL UNLOCKED! ${res.tryout.candidateCode} is ${res.tryout.revealedIdentity?.playerHandle} (${res.tryout.revealedIdentity?.city}) — Score ${res.tryout.meritScore}`,
          'success'
        );
      } else {
        onNotify(
          `Blind rubric locked for ${res.tryout.candidateCode} (${res.tryout.reviewCount}/${res.tryout.requiredReviews} reviews).`,
          'success'
        );
      }
      await loadTryouts();
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setSubmittingReview(false);
    }
  };

  const handleSubmitVod = async (e: React.FormEvent) => {
    e.preventDefault();
    const heroPool = newForm.heroPoolText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (heroPool.length === 0) {
      onNotify('Enter at least one hero/agent in the pool.', 'error');
      return;
    }
    const safeVodUrl = getSafeHttpUrl(newForm.vodUrl);
    if (!safeVodUrl) {
      onNotify('VOD URL must be a valid http:// or https:// link.', 'error');
      return;
    }
    try {
      const res = await api.submitTryout({
        playerHandle: newForm.playerHandle.trim(),
        city: newForm.city.trim(),
        isNri: newForm.isNri,
        pastOrgs: newForm.pastOrgs.trim(),
        discordTag: newForm.discordTag.trim(),
        game: newForm.game,
        role: newForm.role,
        heroPool,
        vodUrl: safeVodUrl,
        vodTitle: newForm.vodTitle.trim(),
        durationSec: Number(newForm.durationSec) || 600,
      });
      setShowSubmitModal(false);
      setNewForm((f) => ({ ...f, playerHandle: '', discordTag: '' }));
      setSelectedId(res.tryout.id);
      onNotify(
        `Submitted & Anonymized as ${res.tryout.candidateCode}! Identity is strictly hidden until 3 blind reviews lock.`,
        'success'
      );
      await loadTryouts();
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  const previewWeighted = computeLiveWeighted(scores);

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-2xl font-bold text-white">
            <EyeOff className="h-6 w-6 text-amber-400" />
            Blind Merit Tryout Engine
          </h2>
          <p className="text-xs text-slate-400">
            Strict Anonymizer active: Player handles, city/NRI status, and past org resumes are cryptographically stripped from API responses until 3 independent reviewers lock grades.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={handleExportTryoutsJson}
            title="Downloads tryouts JSON with strict blind redaction enforced on locked candidates"
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/20"
          >
            <Download className="h-3.5 w-3.5" />
            Export Tryouts JSON
          </button>
          <button
            onClick={() => setFilterAllGames((v) => !v)}
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-amber-500/50"
          >
            {filterAllGames ? 'Showing: All 3 Titles' : `Filtered: ${activeGame}`}
          </button>
          <button
            onClick={() => setShowSubmitModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-amber-400"
          >
            <Plus className="h-4 w-4" />
            Submit Tryout VOD
          </button>
        </div>
      </div>

      {/* Just Unlocked Reveal Banner */}
      {justUnlockedBanner && justUnlockedBanner.revealedIdentity && (
        <div className="relative overflow-hidden rounded-xl border border-emerald-400/50 bg-gradient-to-r from-emerald-950/90 via-slate-900 to-amber-950/70 p-4 shadow-lg shadow-emerald-500/10">
          <button
            onClick={() => setJustUnlockedBanner(null)}
            className="absolute right-3 top-3 text-slate-400 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/40">
              <Sparkles className="h-6 w-6" />
            </div>
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                3/3 Blind Reviews Locked — Identity Unlocked by Pure Merit!
              </div>
              <div className="mt-0.5 text-lg font-bold text-white">
                {justUnlockedBanner.candidateCode} →{' '}
                <span className="text-amber-300">{justUnlockedBanner.revealedIdentity.playerHandle}</span> (
                {justUnlockedBanner.revealedIdentity.city})
              </div>
              <div className="text-xs text-slate-300">
                Weighted Merit Score:{' '}
                <span className="font-mono-num font-bold text-emerald-300">{justUnlockedBanner.meritScore}/100</span> ·{' '}
                {justUnlockedBanner.meritTier} · Past Orgs: {justUnlockedBanner.revealedIdentity.pastOrgs}
              </div>
            </div>
            <button
              onClick={() => openTryoutMeritCard(justUnlockedBanner)}
              className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950 shadow-md shadow-amber-500/20 hover:bg-amber-400"
            >
              <IdCard className="h-4 w-4" />
              Shareable PNG Merit Card
            </button>
          </div>
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left Queue */}
        <div className="space-y-3 lg:col-span-5">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-400">
            <span>Candidate Queue ({tryouts.length})</span>
            <span>Blind Lock Threshold: 3 Reviews</span>
          </div>

          {loading ? (
            <div className="merit-card rounded-xl p-6 text-center text-sm text-slate-400">Loading blind tryout vault...</div>
          ) : (
            <div className="space-y-2.5">
              {tryouts.map((t) => {
                const active = t.id === selected?.id;
                return (
                  <button
                    key={t.id}
                    onClick={() => setSelectedId(t.id)}
                    className={`merit-card w-full rounded-xl p-4 text-left transition ${
                      active ? 'border-amber-400/80 ring-1 ring-amber-400/40' : 'hover:border-slate-500'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono-num text-base font-bold text-white">
                            Candidate #{t.candidateCode}
                          </span>
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-300">
                            {t.game}
                          </span>
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-slate-300">
                            {t.role}
                          </span>
                        </div>
                        <div className="mt-1 text-xs text-slate-400 line-clamp-1">{t.vodTitle}</div>
                      </div>

                      {t.isRevealed ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                          <Unlock className="h-3 w-3" />
                          REVEALED
                        </span>
                      ) : (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                          <Lock className="h-3 w-3" />
                          BLIND {t.reviewCount}/3
                        </span>
                      )}
                    </div>

                    {/* Hero Pool + Status Footer */}
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap gap-1">
                        {t.heroPool.map((hero) => (
                          <span
                            key={hero}
                            className="rounded border border-slate-700/80 bg-slate-900/90 px-1.5 py-0.5 text-[10px] text-slate-300"
                          >
                            {hero}
                          </span>
                        ))}
                      </div>
                      <div className="font-mono-num text-xs font-bold">
                        {t.meritScore !== null ? (
                          <span className={t.meritScore >= 80 ? 'text-emerald-400' : 'text-amber-300'}>
                            {t.meritScore.toFixed(1)} / 100
                          </span>
                        ) : (
                          <span className="text-slate-500">Unscored</span>
                        )}
                      </div>
                    </div>

                    {t.isRevealed && t.revealedIdentity ? (
                      <div className="mt-2.5 flex items-center justify-between rounded-lg border border-emerald-500/20 bg-emerald-950/20 px-2.5 py-1.5 text-[11px]">
                        <span className="font-semibold text-emerald-200">
                          {t.revealedIdentity.playerHandle} · {t.revealedIdentity.city}
                        </span>
                        <span className="text-emerald-400/90">{t.meritTier}</span>
                      </div>
                    ) : (
                      <div className="mt-2.5 flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-1.5 text-[11px] text-slate-400">
                        <span className="flex items-center gap-1.5 font-mono-num">
                          <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
                          IDENTITY REDACTED
                        </span>
                        <span>{Math.max(0, 3 - t.reviewCount)} more review(s) to unlock</span>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Detail & Structured Rubric Evaluator */}
        <div className="lg:col-span-7">
          {!selected ? (
            <div className="merit-card rounded-xl p-10 text-center text-slate-400">Select a candidate to review.</div>
          ) : (
            <div className="space-y-4">
              {/* Candidate Dossier Header */}
              <div className="merit-card rounded-xl p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-mono-num text-2xl font-bold text-white">
                        Candidate #{selected.candidateCode}
                      </h3>
                      <span className="rounded-md bg-cyan-500/15 px-2 py-0.5 text-xs font-semibold text-cyan-300">
                        {selected.game} · {selected.role}
                      </span>
                      <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                        <Clock className="h-3.5 w-3.5" />
                        {formatDuration(selected.durationSec)}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-slate-300">{selected.vodTitle}</p>
                    {(() => {
                      const safeVodHref = getSafeHttpUrl(selected.vodUrl);
                      if (!safeVodHref) {
                        return (
                          <span className="mt-2 inline-flex items-center gap-1.5 rounded border border-rose-500/40 bg-rose-950/40 px-2 py-0.5 text-xs font-medium text-rose-300">
                            <ShieldAlert className="h-3.5 w-3.5" />
                            Blocked unsafe VOD URL (only http:// and https:// links permitted)
                          </span>
                        );
                      }
                      return (
                        <a
                          href={safeVodHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-amber-400 hover:text-amber-300"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          {safeVodHref}
                        </a>
                      );
                    })()}
                  </div>

                  <div className="rounded-xl border border-slate-700/80 bg-slate-900/90 px-4 py-2.5 text-right">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Merit Composite
                    </div>
                    <div className="font-mono-num text-2xl font-bold text-amber-300">
                      {selected.meritScore !== null ? selected.meritScore.toFixed(1) : '—'}
                      <span className="text-xs font-normal text-slate-500"> / 100</span>
                    </div>
                    <div className="text-[11px] font-medium text-emerald-300">
                      {selected.meritTier ?? 'Awaiting First Review'}
                    </div>
                  </div>
                </div>

                {/* Identity Vault Box */}
                <div className="mt-4">
                  {selected.isRevealed && selected.revealedIdentity ? (
                    <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/25 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-300">
                          <UserCheck className="h-4 w-4" />
                          Blind Phase Complete — Verified Identity Unlocked
                        </div>
                        <button
                          onClick={() => openTryoutMeritCard(selected)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950 shadow-md shadow-amber-500/20 transition hover:bg-amber-400"
                        >
                          <IdCard className="h-3.5 w-3.5" />
                          Merit Card (PNG)
                        </button>
                      </div>
                      <div className="mt-2 grid gap-3 sm:grid-cols-3">
                        <div>
                          <div className="text-[10px] uppercase text-slate-400">Player Handle</div>
                          <div className="text-base font-bold text-white">{selected.revealedIdentity.playerHandle}</div>
                        </div>
                        <div>
                          <div className="text-[10px] uppercase text-slate-400">City / Region</div>
                          <div className="text-sm font-semibold text-slate-200">
                            {selected.revealedIdentity.city} ({selected.revealedIdentity.regionTag})
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] uppercase text-slate-400">Past Org Resume (Hidden During Review)</div>
                          <div className="text-sm font-semibold text-amber-200">{selected.revealedIdentity.pastOrgs}</div>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-amber-500/30 bg-slate-950/80 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-300">
                          <Lock className="h-4 w-4" />
                          Strict Anonymizer Enforced ({selected.reviewCount}/{selected.requiredReviews} Reviews)
                        </div>
                        <div className="flex gap-1.5">
                          {[0, 1, 2].map((idx) => (
                            <span
                              key={idx}
                              className={`h-2 w-8 rounded-full ${
                                idx < selected.reviewCount ? 'bg-amber-400' : 'bg-slate-800'
                              }`}
                            />
                          ))}
                        </div>
                      </div>
                      <div className="mt-3 grid gap-2 sm:grid-cols-3">
                        {['HANDLE: ████████', 'CITY / NRI: ██████', 'PAST ORGS: ██████████'].map((mask) => (
                          <div
                            key={mask}
                            className="font-mono-num rounded border border-slate-800 bg-slate-900/90 px-2.5 py-1.5 text-[11px] text-slate-500"
                          >
                            {mask}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Current Rubric Averages */}
                {selected.rubricAverages && (
                  <div className="mt-4 grid grid-cols-5 gap-2">
                    {RUBRIC_AXES.map((axis) => (
                      <div key={axis.key} className="rounded-lg border border-slate-800 bg-slate-900/70 p-2 text-center">
                        <div className="text-[10px] text-slate-400">{axis.label.split(' ')[0]}</div>
                        <div className="font-mono-num mt-0.5 text-sm font-bold text-cyan-300">
                          {selected.rubricAverages![axis.key].toFixed(1)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 5-Axis Rubric Grading Form */}
              <form onSubmit={handleReviewSubmit} className="merit-card rounded-xl p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-base font-bold text-white">Submit Structured 5-Axis Blind Review</h4>
                    <p className="text-xs text-slate-400">
                      Every reviewer alias can grade once. Weighted score updates transparently in real time.
                    </p>
                  </div>
                  <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-right">
                    <div className="text-[10px] uppercase text-amber-300">Your Score Preview</div>
                    <div className="font-mono-num text-lg font-bold text-amber-300">{previewWeighted.toFixed(1)}</div>
                  </div>
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="text-xs font-semibold text-slate-300">Reviewer Alias</label>
                    <input
                      value={reviewerAlias}
                      onChange={(e) => setReviewerAlias(e.target.value)}
                      required
                      className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
                      placeholder="e.g. Coach_Tarun"
                    />
                  </div>
                  <div className="flex items-end">
                    <div className="w-full rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-2 text-xs text-slate-400">
                      Existing reviewers:{' '}
                      <span className="text-slate-200">
                        {selected.reviews.length > 0
                          ? selected.reviews.map((r) => r.reviewerAlias).join(', ')
                          : 'None yet'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-4 space-y-3">
                  {RUBRIC_AXES.map((axis) => (
                    <div key={axis.key} className="rounded-lg border border-slate-800/80 bg-slate-900/50 p-3">
                      <div className="flex items-center justify-between text-xs">
                        <div>
                          <span className="font-semibold text-white">{axis.label}</span>
                          <span className="ml-2 rounded bg-slate-800 px-1.5 py-0.5 font-mono-num text-[10px] text-amber-300">
                            {axis.weight}
                          </span>
                          <span className="ml-2 hidden text-[11px] text-slate-500 sm:inline">{axis.hint}</span>
                        </div>
                        <span className="font-mono-num text-sm font-bold text-cyan-300">
                          {scores[axis.key].toFixed(1)} / 10
                        </span>
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={10}
                        step={0.5}
                        value={scores[axis.key]}
                        onChange={(e) =>
                          setScores((prev) => ({ ...prev, [axis.key]: parseFloat(e.target.value) }))
                        }
                        className="mt-2 h-1.5 w-full cursor-pointer accent-amber-400"
                      />
                    </div>
                  ))}
                </div>

                <div className="mt-4">
                  <label className="text-xs font-semibold text-slate-300">VOD Evaluation Notes</label>
                  <textarea
                    rows={2}
                    value={summary}
                    onChange={(e) => setSummary(e.target.value)}
                    placeholder="Specific timestamped habits, cooldown discipline, engage tempo..."
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
                  />
                </div>

                <div className="mt-4 flex items-center justify-between">
                  <span className="text-xs text-slate-400">
                    {selected.reviewCount === 2
                      ? '⚡ Submitting this 3rd review will immediately unlock candidate identity!'
                      : `Progress: ${selected.reviewCount} / 3 blind reviews locked`}
                  </span>
                  <button
                    type="submit"
                    disabled={submittingReview}
                    className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {submittingReview
                      ? 'Locking...'
                      : selected.reviewCount === 2
                      ? 'Lock 3rd Grade & Unlock Identity'
                      : 'Lock Blind Rubric Grade'}
                  </button>
                </div>
              </form>

              {/* Submitted Reviews Audit Log */}
              <div className="merit-card rounded-xl p-5">
                <h4 className="text-sm font-bold uppercase tracking-wider text-slate-300">
                  Locked Reviewer Audit Trail ({selected.reviews.length})
                </h4>
                {selected.reviews.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-500">No reviews cast yet. Be the first blind evaluator.</p>
                ) : (
                  <div className="mt-3 space-y-2.5">
                    {selected.reviews.map((rev) => (
                      <div key={rev.id} className="rounded-lg border border-slate-800 bg-slate-900/70 p-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-white">{rev.reviewerAlias}</span>
                          <span className="font-mono-num rounded bg-amber-500/15 px-2 py-0.5 text-xs font-bold text-amber-300">
                            {rev.weightedScore.toFixed(1)} / 100
                          </span>
                        </div>
                        <p className="mt-1.5 text-xs text-slate-300">{rev.summary}</p>
                        <div className="font-mono-num mt-2 flex flex-wrap gap-2 text-[10px] text-slate-400">
                          <span>MEC {rev.mechanics}</span>
                          <span>POS {rev.positioning}</span>
                          <span>COM {rev.commsTiming}</span>
                          <span>ULT {rev.ultEconomy}</span>
                          <span>ADP {rev.adaptability}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Submit Tryout VOD Modal */}
      {showSubmitModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="merit-card w-full max-w-lg rounded-2xl p-6">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-white">Submit Tryout VOD (Auto-Anonymized)</h3>
              <button onClick={() => setShowSubmitModal(false)} className="text-slate-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Your handle, city, NRI flag, and past orgs are stored in a sealed vault and strictly stripped from all reviewer views until 3 blind grades lock.
            </p>
            <form onSubmit={handleSubmitVod} className="mt-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-300">Player Handle (Sealed)</label>
                  <input
                    required
                    value={newForm.playerHandle}
                    onChange={(e) => setNewForm({ ...newForm, playerHandle: e.target.value })}
                    placeholder="e.g. MylaporeGenji"
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-300">City (Sealed)</label>
                  <input
                    required
                    value={newForm.city}
                    onChange={(e) => setNewForm({ ...newForm, city: e.target.value })}
                    placeholder="Chennai / Bengaluru / NRI"
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-300">Game</label>
                  <select
                    value={newForm.game}
                    onChange={(e) => setNewForm({ ...newForm, game: e.target.value as GameTitle })}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  >
                    <option value="OW2">Overwatch 2</option>
                    <option value="Valorant">Valorant</option>
                    <option value="Marvel Rivals">Marvel Rivals</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-300">Role</label>
                  <select
                    value={newForm.role}
                    onChange={(e) => setNewForm({ ...newForm, role: e.target.value as PlayerRole })}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  >
                    <option value="Tank">Tank</option>
                    <option value="DPS">DPS</option>
                    <option value="Support">Support</option>
                    <option value="Flex">Flex</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-300">Hero / Agent Pool (comma separated)</label>
                <input
                  required
                  value={newForm.heroPoolText}
                  onChange={(e) => setNewForm({ ...newForm, heroPoolText: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-300">VOD URL</label>
                <input
                  required
                  type="url"
                  value={newForm.vodUrl}
                  onChange={(e) => setNewForm({ ...newForm, vodUrl: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-300">VOD Title / Map Context</label>
                <input
                  required
                  value={newForm.vodTitle}
                  onChange={(e) => setNewForm({ ...newForm, vodTitle: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate-300">Past Orgs (Sealed from Bias)</label>
                  <input
                    value={newForm.pastOrgs}
                    onChange={(e) => setNewForm({ ...newForm, pastOrgs: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  />
                </div>
                <div className="flex items-center gap-2 pt-6">
                  <input
                    id="nri-check"
                    type="checkbox"
                    checked={newForm.isNri}
                    onChange={(e) => setNewForm({ ...newForm, isNri: e.target.checked })}
                    className="h-4 w-4 accent-amber-400"
                  />
                  <label htmlFor="nri-check" className="text-xs text-slate-300">
                    NRI / Overseas Resume (Stripped)
                  </label>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowSubmitModal(false)}
                  className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400"
                >
                  Seal Identity &amp; Submit VOD
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
