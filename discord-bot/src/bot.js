import 'dotenv/config';
import { Client, EmbedBuilder, GatewayIntentBits } from 'discord.js';

const TOKEN = process.env.DISCORD_TOKEN;
const API_BASE = (process.env.MERIT_API_BASE || 'http://127.0.0.1:4248/api').replace(/\/+$/, '');
const PREFIX = process.env.COMMAND_PREFIX || '!';

if (!TOKEN) {
  console.error('[MERIT.GG BOT] Missing DISCORD_TOKEN in .env — copy .env.example to .env and add your bot token.');
  process.exit(1);
}

const API_TIMEOUT_MS = 8000;
const DISCORD_TITLE_LIMIT = 256;
const DISCORD_FIELD_NAME_LIMIT = 256;
const DISCORD_FIELD_VALUE_LIMIT = 1024;
const DISCORD_DESCRIPTION_LIMIT = 4096;

function clampEmbedText(value, maxLen = DISCORD_FIELD_VALUE_LIMIT, fallback = 'None') {
  const str = String(value ?? '').trim();
  if (!str) return fallback;
  if (str.length <= maxLen) return str;
  return `${str.slice(0, Math.max(1, maxLen - 1))}…`;
}

async function apiFetch(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `API Error ${res.status}`);
  }
  return data;
}

function normalizeGame(raw) {
  const s = (raw || '').toLowerCase();
  if (s === 'val' || s === 'valorant') return 'Valorant';
  if (s === 'rivals' || s === 'mr' || s === 'marvel') return 'Marvel Rivals';
  return 'OW2';
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
});

client.once('ready', () => {
  console.log(`[MERIT.GG INDIA BOT] Logged in as ${client.user.tag} | API: ${API_BASE}`);
});

client.on('messageCreate', async (message) => {
  if (message.author.bot || !message.content.startsWith(PREFIX)) return;

  const args = message.content.slice(PREFIX.length).trim().split(/\s+/);
  const command = (args.shift() || '').toLowerCase();

  try {
    if (command === 'merit') {
      const game = normalizeGame(args[0]);
      const data = await apiFetch(`/ladder?game=${encodeURIComponent(game)}`);
      const lines = data.entries
        .slice(0, 8)
        .map((e, i) => `\`#${String(i + 1).padStart(2, '0')}\` **${e.handle}** (${e.city}) — \`${Math.round(e.rating)} ±${Math.round(e.rd)}\` [${e.primaryRole} · ${e.tier}]`);

      const embed = new EmbedBuilder()
        .setColor(0xff8c1a)
        .setTitle(clampEmbedText(`MERIT.GG INDIA — ${game} Glicko-2 Ladder`, DISCORD_TITLE_LIMIT))
        .setDescription(clampEmbedText(lines.join('\n'), DISCORD_DESCRIPTION_LIMIT, 'No ranked players yet.'))
        .setFooter({ text: 'Zero Politics · Pure Glicko-2 Merit' });

      await message.reply({ embeds: [embed], allowedMentions: { parse: [] } });
      return;
    }

    if (command === 'pug') {
      const game = normalizeGame(args[0]);
      const lobbySize = Number(args[1]) === 12 ? 12 : 10;
      const ladder = await apiFetch(`/ladder?game=${encodeURIComponent(game)}`);
      const ids = ladder.entries.slice(0, lobbySize).map((e) => e.playerId);

      const solved = await apiFetch('/pugs/solve', {
        method: 'POST',
        body: JSON.stringify({ game, playerIds: ids }),
      });

      const b = solved.bestSplit;
      const formatTeamRoster = (team) =>
        clampEmbedText(
          team.map((p) => `• **${p.handle}** \`[${p.primaryRole}]\` (${Math.round(p.rating)})`).join('\n'),
          DISCORD_FIELD_VALUE_LIMIT,
          'No players'
        );

      const embed = new EmbedBuilder()
        .setColor(0x06b6d4)
        .setTitle(clampEmbedText(`Balanced ${lobbySize / 2}v${lobbySize / 2} PUG — ${game}`, DISCORD_TITLE_LIMIT))
        .addFields(
          {
            name: clampEmbedText(
              `Team A (Avg ${Math.round(b.avgRatingA)} · ${(b.winProbA * 100).toFixed(1)}%)`,
              DISCORD_FIELD_NAME_LIMIT
            ),
            value: formatTeamRoster(b.teamA),
            inline: true,
          },
          {
            name: clampEmbedText(
              `Team B (Avg ${Math.round(b.avgRatingB)} · ${(b.winProbB * 100).toFixed(1)}%)`,
              DISCORD_FIELD_NAME_LIMIT
            ),
            value: formatTeamRoster(b.teamB),
            inline: true,
          }
        )
        .setFooter({
          text: `Fairness ${b.fairnessIndex}% · Rating Δ ${b.ratingDelta} · Evaluated ${solved.evaluatedSplits} splits`,
        });

      await message.reply({ embeds: [embed], allowedMentions: { parse: [] } });
      return;
    }

    if (command === 'veto') {
      const data = await apiFetch('/vetos');
      const room = data.vetos[0];
      if (!room) {
        await message.reply('No active Map-Veto rooms found. Open one on http://127.0.0.1:4248');
        return;
      }

      const embed = new EmbedBuilder()
        .setColor(0x10b981)
        .setTitle(clampEmbedText(`Map-Veto Room: ${room.title}`, DISCORD_TITLE_LIMIT))
        .addFields(
          {
            name: 'Matchup',
            value: clampEmbedText(`**${room.teamA}** vs **${room.teamB}** (${room.game} ${room.format})`, DISCORD_FIELD_VALUE_LIMIT),
          },
          {
            name: 'Turn Status',
            value:
              room.status === 'ACTIVE'
                ? `Team ${room.currentTurnTeam} to **${room.currentAction}**`
                : 'Series Map Rotation Locked!',
          },
          {
            name: 'Banned Maps',
            value: clampEmbedText(room.bannedMaps.join(', '), DISCORD_FIELD_VALUE_LIMIT, 'None yet'),
            inline: true,
          },
          {
            name: 'Picked / Decider',
            value: clampEmbedText(
              room.pickedMaps.map((p, i) => `${i + 1}. ${p.mapName} (${p.pickedBy})`).join('\n'),
              DISCORD_FIELD_VALUE_LIMIT,
              'None yet'
            ),
            inline: true,
          }
        );

      await message.reply({ embeds: [embed], allowedMentions: { parse: [] } });
      return;
    }

    if (command === 'tryout') {
      const data = await apiFetch('/tryouts');
      const blind = data.tryouts.filter((t) => !t.isRevealed);
      const lines = blind.map(
        (t) => `🔒 **#${t.candidateCode}** · ${t.game} · ${t.role} · \`${t.reviewCount}/3 reviews\` (Identity Sealed)`
      );

      const embed = new EmbedBuilder()
        .setColor(0xf59e0b)
        .setTitle(clampEmbedText(`Blind Tryout Queue (${blind.length} Awaiting Lock)`, DISCORD_TITLE_LIMIT))
        .setDescription(
          clampEmbedText(lines.join('\n'), DISCORD_DESCRIPTION_LIMIT, 'All VODs have been evaluated and unlocked!')
        )
        .setFooter({ text: 'Grade blind at http://127.0.0.1:4248 — Zero NRI / Resume Bias' });

      await message.reply({ embeds: [embed], allowedMentions: { parse: [] } });
      return;
    }

    if (command === 'help') {
      await message.reply(
        '**MERIT.GG INDIA Commands:**\n' +
          `• \`${PREFIX}merit [ow2|val|rivals]\` — Top Glicko-2 ladder\n` +
          `• \`${PREFIX}pug [ow2|val|rivals] [10|12]\` — Solve fairest balanced PUG split\n` +
          `• \`${PREFIX}veto\` — Check active Map-Veto room\n` +
          `• \`${PREFIX}tryout\` — List blind-locked VOD candidates`
      );
    }
  } catch (err) {
    await message.reply(`Error talking to Merit.gg API: \`${err.message}\``);
  }
});

client.login(TOKEN);
