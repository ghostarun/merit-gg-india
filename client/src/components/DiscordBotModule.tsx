import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Terminal,
  Play,
  Copy,
  Check,
  Sparkles,
  Send,
  FileJson,
  FileText,
  ShieldAlert,
  Lock,
  Unlock,
  Webhook,
  RefreshCw,
} from 'lucide-react';
import { api, ApiError } from '../api';
import type {
  DiscordEmbedPreviewResponse,
  DiscordEmbedType,
  GameTitle,
  TryoutPublicView,
} from '../types';

interface Props {
  activeGame: GameTitle;
  refreshTick: number;
  onNotify: (msg: string, tone?: 'success' | 'info' | 'error') => void;
}

interface BotMessage {
  id: string;
  author: 'Tarun' | 'MERIT.GG BOT';
  command?: string;
  title?: string;
  body: string;
  ts: string;
}

function intColorToHex(color: number): string {
  return `#${Math.max(0, color).toString(16).padStart(6, '0')}`;
}

/**
 * Lightweight Discord inline markdown renderer for **bold** and `code` inside preview cards.
 */
function renderDiscordInline(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={idx} className="font-semibold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code key={idx} className="rounded bg-[#1E1F22] px-1 py-0.5 font-mono-num text-[11px] text-[#DBDEE1]">
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export const DiscordBotModule: React.FC<Props> = ({ activeGame, refreshTick, onNotify }) => {
  // ---- Rich Embed Announcement Studio state ----
  const [embedType, setEmbedType] = useState<DiscordEmbedType>('ladder_top5');
  const [embedGame, setEmbedGame] = useState<GameTitle>(activeGame);
  const [pugMapName, setPugMapName] = useState('Ilios');
  const [tryouts, setTryouts] = useState<TryoutPublicView[]>([]);
  const [selectedTryoutCode, setSelectedTryoutCode] = useState<string>('TR-415');
  const [preview, setPreview] = useState<DiscordEmbedPreviewResponse | null>(null);
  const [previewError, setPreviewError] = useState<{ status?: number; message: string; isBlindBlocked: boolean } | null>(
    null
  );
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [showRawJson, setShowRawJson] = useState(false);

  const [webhookUrl, setWebhookUrl] = useState('');
  const [sendingWebhook, setSendingWebhook] = useState(false);
  const [copiedMode, setCopiedMode] = useState<'json' | 'md' | 'env' | null>(null);
  const previewReqSeqRef = useRef(0);

  // ---- Interactive Bot Sandbox state ----
  const [messages, setMessages] = useState<BotMessage[]>([
    {
      id: 'welcome',
      author: 'MERIT.GG BOT',
      title: 'MERIT.GG INDIA — Live Discord Bridge Online',
      body: 'Connected to http://127.0.0.1:4248/api. Try clicking any command below (!merit, !pug, !veto, !tryout) to run live API queries directly from this console!',
      ts: 'NOW',
    },
  ]);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    setEmbedGame(activeGame);
    setPugMapName(
      activeGame === 'OW2' ? 'Ilios' : activeGame === 'Valorant' ? 'Ascent' : 'Tokyo 2099: Shin-Shibuya'
    );
  }, [activeGame]);

  useEffect(() => {
    api
      .getTryouts()
      .then((res) => {
        setTryouts(res.tryouts);
        if (res.tryouts.length > 0 && !res.tryouts.some((t) => t.candidateCode === selectedTryoutCode)) {
          const firstRevealed = res.tryouts.find((t) => t.isRevealed) ?? res.tryouts[0];
          setSelectedTryoutCode(firstRevealed.candidateCode);
        }
      })
      .catch(() => {
        // ignore transient error
      });
  }, [refreshTick]);

  const fetchEmbedPreview = async (
    nextType: DiscordEmbedType = embedType,
    nextGame: GameTitle = embedGame,
    nextCode: string = selectedTryoutCode,
    nextMap: string = pugMapName
  ) => {
    const reqSeq = ++previewReqSeqRef.current;
    const trimmedMap = nextMap.trim();
    setLoadingPreview(true);
    setPreviewError(null);
    try {
      const res = await api.previewDiscordEmbed(
        nextType === 'tryout_reveal'
          ? { type: 'tryout_reveal', candidateCode: nextCode }
          : nextType === 'balanced_pug'
          ? { type: 'balanced_pug', game: nextGame, ...(trimmedMap.length >= 2 ? { mapName: trimmedMap } : {}) }
          : { type: 'ladder_top5', game: nextGame }
      );
      if (reqSeq !== previewReqSeqRef.current) return;
      setPreview(res);
    } catch (err) {
      if (reqSeq !== previewReqSeqRef.current) return;
      setPreview(null);
      if (err instanceof ApiError) {
        setPreviewError({
          status: err.status,
          message: err.message,
          isBlindBlocked: err.status === 403 || err.code === 'BLIND_LOCKED',
        });
      } else {
        setPreviewError({
          message: (err as Error).message,
          isBlindBlocked: false,
        });
      }
    } finally {
      if (reqSeq === previewReqSeqRef.current) {
        setLoadingPreview(false);
      }
    }
  };

  useEffect(() => {
    // MG-10: Keep preview strictly synced with pugMapName (debounced while typing) so preview === dispatched payload
    const delayMs = embedType === 'balanced_pug' ? 220 : 0;
    const timer = window.setTimeout(() => {
      fetchEmbedPreview(embedType, embedGame, selectedTryoutCode, pugMapName);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [embedType, embedGame, selectedTryoutCode, pugMapName, refreshTick]);

  const copyPayloadJson = () => {
    if (!preview) return;
    navigator.clipboard?.writeText(JSON.stringify(preview.payload, null, 2));
    setCopiedMode('json');
    setTimeout(() => setCopiedMode(null), 1800);
    onNotify('Copied Discord Embed JSON payload!', 'success');
  };

  const copyFormattedMarkdown = () => {
    if (!preview) return;
    navigator.clipboard?.writeText(preview.markdown);
    setCopiedMode('md');
    setTimeout(() => setCopiedMode(null), 1800);
    onNotify('Copied formatted Discord Markdown announcement!', 'success');
  };

  const handleSendWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!webhookUrl.trim()) {
      onNotify('Paste an official Discord Webhook URL first.', 'error');
      return;
    }
    setSendingWebhook(true);
    try {
      const trimmedMap = pugMapName.trim();
      const res = await api.announceDiscordEmbed({
        type: embedType,
        game: embedGame,
        mapName: embedType === 'balanced_pug' && trimmedMap.length >= 2 ? trimmedMap : undefined,
        candidateCode: embedType === 'tryout_reveal' ? selectedTryoutCode : undefined,
        webhookUrl: webhookUrl.trim(),
      });
      if (res.delivered) {
        onNotify(`Dispatched Rich Embed to Discord Webhook (HTTP ${res.discordStatus ?? 204})!`, 'success');
      }
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setSendingWebhook(false);
    }
  };

  const runBotCommand = async (cmd: '!merit' | '!pug' | '!veto' | '!tryout') => {
    setRunning(true);
    const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const fullCmd = cmd === '!merit' ? `!merit ${activeGame}` : cmd === '!pug' ? `!pug ${activeGame} 10` : cmd;

    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, author: 'Tarun', body: fullCmd, ts: now }]);

    try {
      if (cmd === '!merit') {
        const res = await api.getLadder(activeGame);
        const top5 = res.entries
          .slice(0, 5)
          .map(
            (e, i) =>
              `#${i + 1} ${e.handle.padEnd(16)} ${Math.round(e.rating)} ±${Math.round(e.rd)} [${e.primaryRole} · ${e.city}]`
          )
          .join('\n');
        setMessages((prev) => [
          ...prev,
          {
            id: `b-${Date.now()}`,
            author: 'MERIT.GG BOT',
            title: `🏆 ${activeGame} Glicko-2 Merit Ladder (Top 5)`,
            body: top5,
            ts: now,
          },
        ]);
      } else if (cmd === '!pug') {
        const lad = await api.getLadder(activeGame);
        const ids = lad.entries.slice(0, 10).map((e) => e.playerId);
        const solved = await api.solvePug(activeGame, ids);
        const b = solved.bestSplit;
        const body = [
          `Fairness: ${b.fairnessIndex}% | Δ ${b.ratingDelta} SR | Win Prob: ${(b.winProbA * 100).toFixed(1)}% vs ${(b.winProbB * 100).toFixed(1)}%`,
          `🔵 TEAM A (${Math.round(b.avgRatingA)}): ${b.teamA.map((p) => `${p.handle}[${p.primaryRole[0]}]`).join(', ')}`,
          `🔴 TEAM B (${Math.round(b.avgRatingB)}): ${b.teamB.map((p) => `${p.handle}[${p.primaryRole[0]}]`).join(', ')}`,
        ].join('\n');
        setMessages((prev) => [
          ...prev,
          {
            id: `b-${Date.now()}`,
            author: 'MERIT.GG BOT',
            title: `⚖️ Balanced 5v5 PUG Solved (${solved.evaluatedSplits} splits checked)`,
            body,
            ts: now,
          },
        ]);
      } else if (cmd === '!veto') {
        const res = await api.getVetos();
        const active = res.vetos[0];
        const body = active
          ? `Room: ${active.title} (${active.game} ${active.format})\nTeams: ${active.teamA} vs ${active.teamB}\nStatus: ${active.status}\nNext Turn: ${
              active.status === 'ACTIVE'
                ? `Team ${active.currentTurnTeam} to ${active.currentAction}`
                : 'Series Locked'
            }\nRemaining: ${active.remainingMaps.join(', ') || 'None'}`
          : 'No active veto rooms.';
        setMessages((prev) => [
          ...prev,
          {
            id: `b-${Date.now()}`,
            author: 'MERIT.GG BOT',
            title: '🗺️ Live Map-Veto Status',
            body,
            ts: now,
          },
        ]);
      } else if (cmd === '!tryout') {
        const res = await api.getTryouts();
        const blind = res.tryouts.filter((t) => !t.isRevealed);
        const lines = blind
          .slice(0, 4)
          .map((t) => `🔒 #${t.candidateCode} · ${t.game} · ${t.role} · ${t.reviewCount}/3 reviews (Identity Redacted)`)
          .join('\n');
        setMessages((prev) => [
          ...prev,
          {
            id: `b-${Date.now()}`,
            author: 'MERIT.GG BOT',
            title: `🕵️ Blind Tryout Queue (${blind.length} Awaiting Lock)`,
            body: lines || 'All submitted VODs have unlocked merit reveals!',
            ts: now,
          },
        ]);
      }
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setRunning(false);
    }
  };

  const envSnippet = `DISCORD_TOKEN=your_discord_bot_token_here
MERIT_API_BASE=http://127.0.0.1:4248/api
COMMAND_PREFIX=!`;

  const copyEnv = () => {
    navigator.clipboard?.writeText(envSnippet);
    setCopiedMode('env');
    setTimeout(() => setCopiedMode(null), 1800);
    onNotify('Copied discord-bot/.env template!', 'info');
  };

  const activeEmbed = preview?.payload.embeds[0] ?? null;
  const nowClock = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  return (
    <div className="space-y-6">
      <div>
        <h2 className="flex items-center gap-2 text-2xl font-bold text-white">
          <Bot className="h-6 w-6 text-indigo-400" />
          Discord Rich Embed Announcements &amp; Live Bot Bridge
        </h2>
        <p className="text-xs text-slate-400">
          Generate authentic Discord Webhook Rich Embeds for Balanced PUGs, Top 5 Merit Standings, and Verified Blind Tryout Reveals (with strict HTTP 403 Blind-Lock enforcement), or test live <code className="text-indigo-300">discord.js</code> commands.
        </p>
      </div>

      {/* ================= v3 DISCORD RICH EMBED ANNOUNCEMENT ENGINE ================= */}
      <div className="merit-card rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-indigo-400/40 bg-indigo-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-indigo-200">
              <Webhook className="h-3 w-3" />
              v4 Hardened Rich Embed Webhook Engine
            </div>
            <h3 className="mt-1.5 text-lg font-bold text-white">1-Click Discord Announcement Studio</h3>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'balanced_pug' as DiscordEmbedType, label: '⚖️ Balanced PUG' },
                { id: 'ladder_top5' as DiscordEmbedType, label: '🏆 Top 5 Ladder' },
                { id: 'tryout_reveal' as DiscordEmbedType, label: '🔓 Tryout Reveal' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                onClick={() => setEmbedType(opt.id)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
                  embedType === opt.id
                    ? 'border-indigo-400 bg-indigo-500 text-white shadow-md shadow-indigo-500/20'
                    : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 grid gap-5 lg:grid-cols-12">
          {/* Left: Builder Controls & Dispatch */}
          <div className="space-y-4 lg:col-span-5">
            {embedType !== 'tryout_reveal' ? (
              <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/70 p-4">
                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Target Game</label>
                  <div className="mt-1.5 flex gap-1.5">
                    {(['OW2', 'Valorant', 'Marvel Rivals'] as GameTitle[]).map((g) => (
                      <button
                        key={g}
                        onClick={() => setEmbedGame(g)}
                        className={`flex-1 rounded-lg border py-1.5 text-xs font-bold transition ${
                          embedGame === g
                            ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                            : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-white'
                        }`}
                      >
                        {g === 'Marvel Rivals' ? 'Rivals' : g}
                      </button>
                    ))}
                  </div>
                </div>

                {embedType === 'balanced_pug' && (
                  <div>
                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Lobby Map Name
                    </label>
                    <div className="mt-1.5 flex gap-2">
                      <input
                        value={pugMapName}
                        onChange={(e) => setPugMapName(e.target.value)}
                        className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
                        placeholder="e.g. Ilios, Ascent, Shin-Shibuya"
                      />
                      <button
                        type="button"
                        onClick={() => fetchEmbedPreview('balanced_pug', embedGame, selectedTryoutCode, pugMapName)}
                        className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-bold text-cyan-200 hover:bg-cyan-500/25"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Refresh
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/70 p-4">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Select Tryout Candidate
                  </label>
                  <span className="text-[10px] font-semibold text-emerald-300">HTTP 403 Blind Guard Active</span>
                </div>
                <select
                  value={selectedTryoutCode}
                  onChange={(e) => setSelectedTryoutCode(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-white"
                >
                  {tryouts.map((t) => (
                    <option key={t.id} value={t.candidateCode}>
                      {t.isRevealed
                        ? `🔓 #${t.candidateCode} — ${t.revealedIdentity?.playerHandle} (${t.game} · ${t.meritScore}/100)`
                        : `🔒 #${t.candidateCode} — BLIND LOCKED (${t.reviewCount}/3 reviews · Refused 403)`}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] leading-relaxed text-slate-400">
                  Selecting a <span className="font-semibold text-rose-300">🔒 BLIND LOCKED</span> candidate (such as{' '}
                  <code className="text-amber-300">#TR-409</code>) triggers a strict server-side{' '}
                  <strong className="text-rose-300">HTTP 403</strong> refusal so zero handles, cities, or orgs can ever leak.
                </p>
              </div>
            )}

            {/* 1-Click Copy Actions */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={!preview}
                onClick={copyPayloadJson}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-indigo-500/40 bg-indigo-500/15 px-3 py-2.5 text-xs font-bold text-indigo-200 transition hover:bg-indigo-500 hover:text-white disabled:opacity-40"
              >
                {copiedMode === 'json' ? <Check className="h-3.5 w-3.5 text-emerald-300" /> : <FileJson className="h-3.5 w-3.5" />}
                {copiedMode === 'json' ? 'Copied JSON!' : 'Copy Embed JSON'}
              </button>
              <button
                type="button"
                disabled={!preview}
                onClick={copyFormattedMarkdown}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/15 px-3 py-2.5 text-xs font-bold text-cyan-200 transition hover:bg-cyan-500 hover:text-slate-950 disabled:opacity-40"
              >
                {copiedMode === 'md' ? <Check className="h-3.5 w-3.5 text-emerald-300" /> : <FileText className="h-3.5 w-3.5" />}
                {copiedMode === 'md' ? 'Copied Markdown!' : 'Copy Markdown'}
              </button>
            </div>

            {/* Live Webhook Dispatch Form */}
            <form onSubmit={handleSendWebhook} className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/80 p-4">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-white">Send to Live Discord Webhook URL</label>
                <span className="font-mono-num text-[10px] text-slate-500">POST /api/discord/announce</span>
              </div>
              <input
                type="url"
                value={webhookUrl}
                onChange={(e) => setWebhookUrl(e.target.value)}
                placeholder="https://discord.com/api/webhooks/123456789/token..."
                className="font-mono-num w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600"
              />
              <button
                type="submit"
                disabled={sendingWebhook || !preview}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-500 py-2 text-xs font-bold text-white shadow-lg shadow-indigo-500/20 transition hover:bg-indigo-400 disabled:opacity-45"
              >
                <Send className="h-3.5 w-3.5" />
                {sendingWebhook ? 'Dispatching to Discord...' : 'Send Rich Embed to Discord Webhook'}
              </button>
            </form>
          </div>

          {/* Right: Realistic Discord Dark-Mode Embed Preview */}
          <div className="flex flex-col justify-between rounded-xl border border-[#1E1F22] bg-[#313338] p-4 shadow-2xl lg:col-span-7">
            <div>
              <div className="mb-3 flex items-center justify-between border-b border-[#3F4147] pb-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#B5BAC1]">
                  <span className="text-base text-[#80848E]">#</span>
                  <span>merit-announcements</span>
                  <span className="rounded bg-[#1E1F22] px-1.5 py-0.5 font-mono-num text-[10px] text-indigo-300">
                    DISCORD DARK PREVIEW
                  </span>
                </div>
                <button
                  type="button"
                  disabled={!preview}
                  onClick={() => setShowRawJson((v) => !v)}
                  className="rounded border border-[#4E5058] bg-[#2B2D31] px-2 py-0.5 font-mono-num text-[10px] text-[#DBDEE1] hover:bg-[#383A40] disabled:opacity-40"
                >
                  {showRawJson ? 'Visual Preview' : 'Inspect JSON'}
                </button>
              </div>

              {loadingPreview ? (
                <div className="py-12 text-center text-xs text-[#949BA4]">Building Discord Rich Embed payload...</div>
              ) : previewError ? (
                <div
                  className={`rounded-xl border p-4 ${
                    previewError.isBlindBlocked
                      ? 'border-rose-500/60 bg-rose-950/45 text-rose-100'
                      : 'border-amber-500/50 bg-amber-950/35 text-amber-100'
                  }`}
                >
                  <div className="flex items-center gap-2 text-sm font-bold">
                    {previewError.isBlindBlocked ? (
                      <Lock className="h-4 w-4 text-rose-400" />
                    ) : (
                      <ShieldAlert className="h-4 w-4 text-amber-400" />
                    )}
                    {previewError.isBlindBlocked
                      ? `HTTP ${previewError.status ?? 403} — BLIND ANONYMIZATION SHIELD BLOCKED`
                      : `Embed Preview Error (${previewError.status ?? 'ERR'})`}
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-slate-200">{previewError.message}</p>
                  {previewError.isBlindBlocked && (
                    <div className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-950/40 px-2.5 py-1 text-[11px] font-semibold text-emerald-300">
                      <Unlock className="h-3.5 w-3.5" />
                      Zero handles, cities, orgs, or Discord tags leaked in API response.
                    </div>
                  )}
                </div>
              ) : showRawJson && preview ? (
                <pre className="font-mono-num max-h-[320px] overflow-auto rounded-lg border border-[#1E1F22] bg-[#1E1F22] p-3 text-[11px] leading-relaxed text-emerald-300">
                  {JSON.stringify(preview.payload, null, 2)}
                </pre>
              ) : activeEmbed ? (
                <div className="flex items-start gap-3">
                  {/* Discord Bot Avatar */}
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full border border-amber-400/60 bg-[#1E1F22]">
                    <img
                      src="/images/merit-gg-india-192.png"
                      alt="MERIT.GG"
                      className="h-full w-full object-cover"
                    />
                  </div>

                  {/* Message + Rich Embed Card */}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-semibold text-white">{preview?.payload.username}</span>
                      <span className="rounded bg-[#5865F2] px-1.5 py-0.5 text-[9px] font-bold tracking-wide text-white">
                        APP
                      </span>
                      <span className="text-[11px] text-[#949BA4]">Today at {nowClock}</span>
                    </div>

                    {preview?.payload.content && (
                      <p className="mt-1 text-[13px] text-[#DBDEE1]">{renderDiscordInline(preview.payload.content)}</p>
                    )}

                    {/* Discord Embed Card */}
                    <div
                      className="mt-2 max-w-xl rounded bg-[#2B2D31] p-3.5 shadow-md"
                      style={{ borderLeft: `4px solid ${intColorToHex(activeEmbed.color)}` }}
                    >
                      {activeEmbed.author?.name && (
                        <div className="text-[11px] font-bold tracking-wide text-[#DBDEE1]">
                          {activeEmbed.author.name}
                        </div>
                      )}
                      <div className="mt-1 text-sm font-bold text-white">{activeEmbed.title}</div>
                      {activeEmbed.description && (
                        <div className="mt-1.5 space-y-1 whitespace-pre-line text-xs leading-relaxed text-[#DBDEE1]">
                          {activeEmbed.description.split('\n').map((line, i) => (
                            <div key={i}>{renderDiscordInline(line)}</div>
                          ))}
                        </div>
                      )}

                      {activeEmbed.fields.length > 0 && (
                        <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                          {activeEmbed.fields.map((field, idx) => (
                            <div
                              key={idx}
                              className={field.inline === false ? 'sm:col-span-2' : 'sm:col-span-1'}
                            >
                              <div className="text-[11px] font-bold text-white">{field.name}</div>
                              <div className="mt-0.5 whitespace-pre-line text-[11px] leading-relaxed text-[#DBDEE1]">
                                {field.value.split('\n').map((line, li) => (
                                  <div key={li}>{renderDiscordInline(line)}</div>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {activeEmbed.footer?.text && (
                        <div className="mt-3 border-t border-[#3F4147] pt-2 text-[10px] font-medium text-[#949BA4]">
                          {activeEmbed.footer.text} • Today at {nowClock}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      {/* ================= LIVE BOT COMMAND SANDBOX + QUICK START ================= */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Interactive Discord Sandbox */}
        <div className="merit-card flex flex-col justify-between rounded-2xl p-5 lg:col-span-7">
          <div>
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <Terminal className="h-4 w-4 text-indigo-400" />
                #merit-gg-pugs-and-tryouts (Live API Simulator)
              </div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-400">
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
                REST API Wired
              </span>
            </div>

            <div className="mt-4 max-h-[340px] space-y-3 overflow-y-auto pr-1">
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`rounded-xl border p-3.5 text-xs ${
                    m.author === 'MERIT.GG BOT'
                      ? 'border-indigo-500/35 bg-indigo-950/25'
                      : 'border-slate-800 bg-slate-900/70'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className={`font-bold ${m.author === 'MERIT.GG BOT' ? 'text-indigo-300' : 'text-amber-300'}`}>
                      {m.author}
                    </span>
                    {m.author === 'MERIT.GG BOT' && (
                      <span className="rounded bg-indigo-500 px-1.5 py-0.5 text-[9px] font-bold text-white">APP</span>
                    )}
                    <span className="font-mono-num text-[10px] text-slate-500">{m.ts}</span>
                  </div>
                  {m.title && <div className="mt-1.5 font-bold text-white">{m.title}</div>}
                  <pre className="font-mono-num mt-1 whitespace-pre-wrap text-[11px] leading-relaxed text-slate-300">
                    {m.body}
                  </pre>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-800 pt-4">
            {(['!merit', '!pug', '!veto', '!tryout'] as const).map((cmd) => (
              <button
                key={cmd}
                disabled={running}
                onClick={() => runBotCommand(cmd)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-3.5 py-2 font-mono-num text-xs font-bold text-indigo-200 transition hover:bg-indigo-500 hover:text-white disabled:opacity-50"
              >
                <Play className="h-3 w-3" />
                {cmd}
              </button>
            ))}
          </div>
        </div>

        {/* Setup & Command Spec */}
        <div className="space-y-4 lg:col-span-5">
          <div className="merit-card rounded-2xl p-5">
            <h3 className="flex items-center gap-2 text-base font-bold text-white">
              <Sparkles className="h-4 w-4 text-amber-400" />
              Supported Bot Commands
            </h3>
            <div className="mt-3 space-y-2.5 text-xs">
              {[
                { cmd: '!merit [OW2|Valorant|Marvel Rivals]', desc: 'Posts live Glicko-2 Top 5 standings with RD & tiers.' },
                { cmd: '!pug [game] [10|12]', desc: 'Calls /api/pugs/solve to split lobby into fairest Team A vs B.' },
                { cmd: '!veto [roomId]', desc: 'Displays live Map-Veto room turn, bans, picks & decider.' },
                { cmd: '!tryout', desc: 'Lists active BLIND_LOCKED candidates (zero identity leak!).' },
              ].map((item) => (
                <div key={item.cmd} className="rounded-lg border border-slate-800 bg-slate-900/70 p-2.5">
                  <div className="font-mono-num font-bold text-cyan-300">{item.cmd}</div>
                  <div className="mt-0.5 text-slate-400">{item.desc}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="merit-card rounded-2xl p-5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">Quick Start (`merit-gg-india/discord-bot`)</h3>
              <button
                onClick={copyEnv}
                className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:text-white"
              >
                {copiedMode === 'env' ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                {copiedMode === 'env' ? 'Copied' : 'Copy .env'}
              </button>
            </div>
            <pre className="font-mono-num mt-3 overflow-x-auto rounded-lg border border-slate-800 bg-slate-950 p-3 text-[11px] text-emerald-300">
              {envSnippet}
            </pre>
            <div className="font-mono-num mt-3 rounded-lg border border-slate-800 bg-slate-950 p-3 text-[11px] text-slate-300">
              cd merit-gg-india/discord-bot{'\n'}
              npm install{'\n'}
              copy .env.example .env{'\n'}
              npm start
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
