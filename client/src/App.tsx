import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  EyeOff,
  Scale,
  Swords,
  Trophy,
  PenTool,
  Bot,
  Radio,
  X,
} from 'lucide-react';
import { api } from './api';
import type { GameTitle, OverviewPayload } from './types';
import { OverviewHub, type NavTab } from './components/OverviewHub';
import { BlindTryoutModule } from './components/BlindTryoutModule';
import { LadderPugModule } from './components/LadderPugModule';
import { DraftSimulator } from './components/DraftSimulator';
import { CupVetoModule } from './components/CupVetoModule';
import { WhiteboardModule } from './components/WhiteboardModule';
import { DiscordBotModule } from './components/DiscordBotModule';
import { MeritCardModal, type MeritCardProfile } from './components/MeritCardModal';

interface Toast {
  id: number;
  message: string;
  tone: 'success' | 'info' | 'error';
}

const GAMES: GameTitle[] = ['OW2', 'Valorant', 'Marvel Rivals'];

export function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [activeGame, setActiveGame] = useState<GameTitle>('OW2');
  const [overview, setOverview] = useState<OverviewPayload | null>(null);
  const [sseConnected, setSseConnected] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [meritCardProfile, setMeritCardProfile] = useState<MeritCardProfile | null>(null);

  const notify = (message: string, tone: 'success' | 'info' | 'error' = 'info') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-2), { id, message, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4800);
  };

  const loadOverview = async () => {
    try {
      const data = await api.getOverview();
      setOverview(data);
    } catch {
      // ignore transient startup poll
    }
  };

  useEffect(() => {
    loadOverview();
  }, [refreshTick]);

  // Live SSE real-time sync
  useEffect(() => {
    const es = new EventSource('/api/events');
    es.addEventListener('connected', () => setSseConnected(true));
    const bump = () => setRefreshTick((t) => t + 1);
    const events = [
      'player:created',
      'pug:completed',
      'tryout:submitted',
      'tryout:reviewed',
      'tryout:revealed',
      'tournament:created',
      'tournament:updated',
      'veto:created',
      'veto:updated',
      'note:added',
      'note:deleted',
      'scrim:logged',
      'scrim:deleted',
      'discord:announced',
    ];
    events.forEach((ev) => es.addEventListener(ev, bump));
    es.onerror = () => setSseConnected(false);

    return () => {
      es.close();
    };
  }, []);

  const navItems: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: 'Command Hub', icon: LayoutDashboard },
    { id: 'tryouts', label: 'Blind Tryouts', icon: EyeOff },
    { id: 'ladder', label: 'Ladder & PUGs', icon: Scale },
    { id: 'draft', label: 'Pro Draft', icon: Swords },
    { id: 'cup-veto', label: 'Cup & Veto', icon: Trophy },
    { id: 'whiteboard', label: 'Whiteboard', icon: PenTool },
    { id: 'discord', label: 'Discord Bot', icon: Bot },
  ];

  return (
    <div className="merit-grid-bg min-h-screen text-slate-100">
      {/* Top Broadcast Navigation Header */}
      <header className="sticky top-0 z-40 border-b border-slate-800/90 bg-[#080B11]/92 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 lg:px-6">
          {/* Brand Crest */}
          <button onClick={() => setActiveTab('overview')} className="flex items-center gap-2.5 text-left">
            <div className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-xl border border-amber-400/60 bg-slate-950 shadow-lg shadow-amber-500/20">
              <img
                src="/images/merit-gg-india-192.png"
                alt="MERIT.GG INDIA Shield Emblem"
                className="h-full w-full object-cover"
              />
            </div>
            <div>
              <div className="font-display text-base font-bold leading-none tracking-wide text-white">
                MERIT.GG <span className="text-amber-400">INDIA</span>
              </div>
              <div className="font-mono-num mt-0.5 text-[10px] text-slate-400">
                ZERO-POLITICS ESPORTS ARENA · v4 · PORT 4248
              </div>
            </div>
          </button>

          {/* Primary Nav */}
          <nav className="flex flex-wrap items-center gap-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveTab(item.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    active
                      ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20'
                      : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Active Game Switcher + SSE Live Dot */}
          <div className="flex items-center gap-2.5">
            <div className="inline-flex rounded-lg border border-slate-800 bg-slate-950 p-0.5">
              {GAMES.map((g) => (
                <button
                  key={g}
                  onClick={() => setActiveGame(g)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition ${
                    activeGame === g
                      ? 'bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/40'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {g === 'Marvel Rivals' ? 'Rivals' : g}
                </button>
              ))}
            </div>

            <div
              title={sseConnected ? 'SSE Live Telemetry Connected' : 'Connecting SSE...'}
              className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold sm:inline-flex ${
                sseConnected
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                  : 'border-slate-700 bg-slate-900 text-slate-400'
              }`}
            >
              <Radio className={`h-3 w-3 ${sseConnected ? 'animate-pulse text-emerald-400' : ''}`} />
              {sseConnected ? 'LIVE' : 'SYNC'}
            </div>
          </div>
        </div>
      </header>

      {/* Main Content Workspace */}
      <main className="mx-auto max-w-[1440px] px-4 py-6 lg:px-6">
        {activeTab === 'overview' && (
          <OverviewHub
            overview={overview}
            activeGame={activeGame}
            onNavigate={setActiveTab}
            onSelectGame={setActiveGame}
            onOpenMeritCard={setMeritCardProfile}
          />
        )}
        {activeTab === 'tryouts' && (
          <BlindTryoutModule
            activeGame={activeGame}
            refreshTick={refreshTick}
            onNotify={notify}
            onOpenMeritCard={setMeritCardProfile}
          />
        )}
        {activeTab === 'ladder' && (
          <LadderPugModule
            activeGame={activeGame}
            refreshTick={refreshTick}
            onNotify={notify}
            onOpenMeritCard={setMeritCardProfile}
          />
        )}
        {activeTab === 'draft' && (
          <DraftSimulator activeGame={activeGame} onSelectGame={setActiveGame} onNotify={notify} />
        )}
        {activeTab === 'cup-veto' && (
          <CupVetoModule activeGame={activeGame} refreshTick={refreshTick} onNotify={notify} />
        )}
        {activeTab === 'whiteboard' && (
          <WhiteboardModule activeGame={activeGame} refreshTick={refreshTick} onNotify={notify} />
        )}
        {activeTab === 'discord' && (
          <DiscordBotModule activeGame={activeGame} refreshTick={refreshTick} onNotify={notify} />
        )}
      </main>

      {/* Shareable PNG Merit Card Modal */}
      <MeritCardModal
        profile={meritCardProfile}
        onClose={() => setMeritCardProfile(null)}
        onNotify={notify}
      />

      {/* Toast Stack */}
      {toasts.length > 0 && (
        <div className="fixed bottom-4 right-4 z-50 flex max-w-md flex-col gap-2">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-medium shadow-2xl backdrop-blur-md ${
                t.tone === 'success'
                  ? 'border-emerald-500/50 bg-emerald-950/90 text-emerald-100'
                  : t.tone === 'error'
                  ? 'border-rose-500/50 bg-rose-950/90 text-rose-100'
                  : 'border-cyan-500/50 bg-slate-900/95 text-cyan-100'
              }`}
            >
              <span>{t.message}</span>
              <button
                onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
                className="text-slate-400 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default App;
