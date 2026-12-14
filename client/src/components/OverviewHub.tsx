import React from 'react';
import {
  ShieldCheck,
  EyeOff,
  Scale,
  Trophy,
  PenTool,
  Bot,
  ArrowRight,
  Flame,
  Sparkles,
  CheckCircle2,
  Swords,
  IdCard,
} from 'lucide-react';
import type { GameTitle, LadderEntry, OverviewPayload } from '../types';
import { profileFromLadder, type MeritCardProfile } from './MeritCardModal';

export type NavTab = 'overview' | 'tryouts' | 'ladder' | 'draft' | 'cup-veto' | 'whiteboard' | 'discord';

interface Props {
  overview: OverviewPayload | null;
  activeGame: GameTitle;
  onNavigate: (tab: NavTab) => void;
  onSelectGame: (game: GameTitle) => void;
  onOpenMeritCard: (profile: MeritCardProfile) => void;
}

const TIER_COLORS: Record<string, string> = {
  SOVEREIGN: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  APEX: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40',
  VANGUARD: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
  CONTENDER: 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40',
  PROSPECT: 'bg-slate-600/25 text-slate-300 border-slate-500/40',
};

export const OverviewHub: React.FC<Props> = ({ overview, activeGame, onNavigate, onSelectGame, onOpenMeritCard }) => {
  const games: GameTitle[] = ['OW2', 'Valorant', 'Marvel Rivals'];

  return (
    <div className="space-y-6">
      {/* Hero Banner */}
      <div className="merit-card relative overflow-hidden rounded-2xl p-6 lg:p-8">
        <div className="pointer-events-none absolute -right-12 -top-12 h-64 w-64 rounded-full bg-amber-500/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-16 left-1/3 h-56 w-56 rounded-full bg-cyan-500/10 blur-3xl" />

        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-2xl space-y-3">
            <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-amber-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              Zero Politics · Zero NRI-Resume Bias · Pure Math &amp; VOD Merit
            </div>
            <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
              MERIT.GG <span className="text-amber-400">INDIA</span>
            </h1>
            <p className="text-sm leading-relaxed text-slate-300 sm:text-base">
              Built for Chennai, Bengaluru, Mumbai, Delhi, Hyderabad &amp; every Indian grinder tired of clout rosters.
              Evaluate tryouts strictly blind, balance 5v5 / 6v6 PUGs with real <span className="font-mono-num text-cyan-300">Glicko-2</span> math,
              run live map-vetos, and export tactical playbooks in one click.
            </p>
            <div className="flex flex-wrap gap-2.5 pt-2">
              <button
                onClick={() => onNavigate('tryouts')}
                className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2.5 text-sm font-semibold text-slate-950 shadow-lg shadow-amber-500/20 transition hover:bg-amber-400"
              >
                <EyeOff className="h-4 w-4" />
                Grade Blind Tryouts
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                onClick={() => onNavigate('ladder')}
                className="inline-flex items-center gap-2 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-4 py-2.5 text-sm font-semibold text-cyan-200 transition hover:bg-cyan-500/20"
              >
                <Scale className="h-4 w-4" />
                1-Click Balanced PUG
              </button>
              <button
                onClick={() => onNavigate('draft')}
                className="inline-flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-sm font-semibold text-emerald-200 transition hover:bg-emerald-500/20"
              >
                <Swords className="h-4 w-4" />
                Pro Hero Draft
              </button>
              <button
                onClick={() => onNavigate('whiteboard')}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-600 bg-slate-800/70 px-4 py-2.5 text-sm font-semibold text-slate-200 transition hover:border-slate-400"
              >
                <PenTool className="h-4 w-4" />
                Tactical Whiteboard
              </button>
            </div>
          </div>

          {/* Live Audit Telemetry */}
          <div className="grid grid-cols-2 gap-3 sm:min-w-[320px]">
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/25 p-3.5">
              <div className="text-[11px] font-medium uppercase tracking-wider text-emerald-300">Blind Audit Rate</div>
              <div className="font-mono-num mt-1 text-2xl font-bold text-emerald-400">
                {overview?.zeroPoliticsScore ?? '100%'}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-400">0 resume leaks before 3 locks</div>
            </div>
            <div className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-3.5">
              <div className="text-[11px] font-medium uppercase tracking-wider text-amber-300">Active Blind VODs</div>
              <div className="font-mono-num mt-1 text-2xl font-bold text-amber-300">
                {overview?.blindLockedCount ?? 0}
                <span className="ml-1 text-xs font-normal text-slate-400">/ {overview?.tryoutsTotal ?? 0}</span>
              </div>
              <div className="mt-0.5 text-[11px] text-slate-400">{overview?.totalReviews ?? 0} rubric grades cast</div>
            </div>
            <div className="rounded-xl border border-cyan-500/30 bg-cyan-950/20 p-3.5">
              <div className="text-[11px] font-medium uppercase tracking-wider text-cyan-300">Registered Grinders</div>
              <div className="font-mono-num mt-1 text-2xl font-bold text-cyan-300">{overview?.playersCount ?? 0}</div>
              <div className="mt-0.5 text-[11px] text-slate-400">{overview?.pugsPlayed ?? 0} balanced PUGs logged</div>
            </div>
            <div className="rounded-xl border border-rose-500/30 bg-rose-950/20 p-3.5">
              <div className="text-[11px] font-medium uppercase tracking-wider text-rose-300">Live Cups &amp; Vetos</div>
              <div className="font-mono-num mt-1 text-2xl font-bold text-rose-300">
                {(overview?.activeTournaments ?? 0) + (overview?.activeVetos ?? 0)}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-400">{overview?.coachingNotesCount ?? 0} VOD notes synced</div>
            </div>
          </div>
        </div>
      </div>

      {/* 6 Core Module Quick Launch Grid */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-6">
        {[
          {
            id: 'tryouts' as NavTab,
            title: 'Blind Tryout Engine',
            desc: 'Strips handles, city & NRI resumes. Identity unlocks only after 3 rubric reviews.',
            icon: EyeOff,
            accent: 'text-amber-400 border-amber-500/30 bg-amber-500/10',
            cta: `${overview?.blindLockedCount ?? 0} Awaiting Lock`,
          },
          {
            id: 'ladder' as NavTab,
            title: 'Glicko-2 & PUG Solver',
            desc: 'Combinatorial 5v5/6v6 splitter, PNG Merit Cards & 1-click CSV ladder exports.',
            icon: Scale,
            accent: 'text-cyan-400 border-cyan-500/30 bg-cyan-500/10',
            cta: 'Launch Matchmaker',
          },
          {
            id: 'draft' as NavTab,
            title: 'Pro Hero Draft',
            desc: 'Alternating OW2, Valorant & Rivals ban-pick simulator with synergy tags & timer.',
            icon: Swords,
            accent: 'text-rose-400 border-rose-500/30 bg-rose-500/10',
            cta: 'Start Ban/Pick',
          },
          {
            id: 'cup-veto' as NavTab,
            title: 'Cup Bracket & Veto',
            desc: '8-team Double/Single Elim brackets + live BO1/BO3 Map-Veto shot-clock.',
            icon: Trophy,
            accent: 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10',
            cta: `${overview?.activeVetos ?? 0} Live Rooms`,
          },
          {
            id: 'whiteboard' as NavTab,
            title: 'Tactical Whiteboard',
            desc: 'HTML5 Canvas playbooks, hero tokens, arrows, 1-click PNG export & VOD notes.',
            icon: PenTool,
            accent: 'text-purple-400 border-purple-500/30 bg-purple-500/10',
            cta: 'Open Playbook',
          },
          {
            id: 'discord' as NavTab,
            title: 'Discord Bot Bridge',
            desc: 'Ready discord.js scaffold (!pug, !veto, !merit, !tryout) wired to live REST API.',
            icon: Bot,
            accent: 'text-indigo-400 border-indigo-500/30 bg-indigo-500/10',
            cta: 'Test Commands',
          },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.id}
              onClick={() => onNavigate(card.id)}
              className="merit-card group flex flex-col justify-between rounded-xl p-4 text-left transition hover:-translate-y-0.5 hover:border-amber-500/50"
            >
              <div>
                <div className={`inline-flex rounded-lg border p-2 ${card.accent}`}>
                  <Icon className="h-4 w-4" />
                </div>
                <h3 className="mt-3 text-base font-bold text-white group-hover:text-amber-300">{card.title}</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">{card.desc}</p>
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-slate-800 pt-2.5 text-xs font-semibold text-slate-300 group-hover:text-amber-300">
                <span>{card.cta}</span>
                <ArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5" />
              </div>
            </button>
          );
        })}
      </div>

      {/* Top Merit Leaders Across All 3 Titles */}
      <div className="grid gap-4 lg:grid-cols-3">
        {games.map((game) => {
          const leaders = overview?.topPlayersByGame?.[game] ?? [];
          const isSelected = activeGame === game;
          return (
            <div
              key={game}
              className={`merit-card rounded-xl p-5 transition ${
                isSelected ? 'ring-1 ring-amber-500/60' : ''
              }`}
            >
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Glicko-2 Top 3
                  </span>
                  <h3 className="text-lg font-bold text-white">{game}</h3>
                </div>
                <button
                  onClick={() => {
                    onSelectGame(game);
                    onNavigate('ladder');
                  }}
                  className="rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1 text-xs font-medium text-slate-200 hover:border-amber-400 hover:text-amber-300"
                >
                  Full Ladder
                </button>
              </div>

              <div className="mt-4 space-y-2.5">
                {leaders.map((p: LadderEntry, idx) => (
                  <button
                    key={p.playerId}
                    onClick={() => onOpenMeritCard(profileFromLadder(p))}
                    title="Click to generate 800×460 PNG Merit Player Card"
                    className="group flex w-full items-center justify-between rounded-lg border border-slate-800/90 bg-slate-900/70 px-3 py-2.5 text-left transition hover:border-amber-500/50 hover:bg-slate-800/70"
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className={`font-mono-num flex h-7 w-7 items-center justify-center rounded-md text-xs font-bold ${
                          idx === 0
                            ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40'
                            : idx === 1
                            ? 'bg-slate-400/20 text-slate-200'
                            : 'bg-orange-900/30 text-orange-300'
                        }`}
                      >
                        #{idx + 1}
                      </div>
                      <div>
                        <div className="flex items-center gap-1.5 text-sm font-semibold text-white group-hover:text-amber-300">
                          {p.handle}
                          {p.streak >= 3 && <Flame className="h-3.5 w-3.5 text-amber-400" />}
                          <IdCard className="h-3.5 w-3.5 text-slate-500 opacity-0 transition group-hover:text-amber-400 group-hover:opacity-100" />
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {p.city} · {p.primaryRole} · {p.wins}W-{p.losses}L
                        </div>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-mono-num text-sm font-bold text-cyan-300">{Math.round(p.rating)}</div>
                      <span
                        className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                          TIER_COLORS[p.tier] ?? TIER_COLORS.PROSPECT
                        }`}
                      >
                        {p.tier}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {/* Zero-Politics Protocol Footer Strip */}
      <div className="merit-card flex flex-col gap-3 rounded-xl px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <Sparkles className="h-5 w-5 text-amber-400" />
          <div className="text-xs text-slate-300">
            <span className="font-semibold text-white">Try the Live Blind Reveal Demo:</span> Open{' '}
            <span className="font-mono-num text-amber-300">Candidate #TR-409 (2/3 reviews)</span> in Blind Tryouts and
            submit the 3rd rubric review to watch the strict anonymizer unlock their true identity &amp; Merit Score live!
          </div>
        </div>
        <button
          onClick={() => onNavigate('tryouts')}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25"
        >
          <CheckCircle2 className="h-3.5 w-3.5" />
          Review TR-409 Now
        </button>
      </div>
    </div>
  );
};
