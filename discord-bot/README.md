# MERIT.GG INDIA — Discord Bot (`discord-bot/`)

Ready-to-run `discord.js` v14 companion bot wired directly to Merit.gg India's local REST API (`http://127.0.0.1:4248/api`).

## Commands
- `!merit [ow2|val|rivals]` — Displays live Glicko-2 standings with RD & Merit Tiers.
- `!pug [ow2|val|rivals] [10|12]` — Calls `/api/pugs/solve` to generate the fairest Team A vs Team B split.
- `!veto` — Displays live Map-Veto status, current turn, bans, and picks.
- `!tryout` — Lists blind-locked tryout candidates awaiting 3 rubric reviews (zero identity leakage).

## Setup
```powershell
cd discord-bot
npm install
Copy-Item .env.example .env
# Add your DISCORD_TOKEN in .env
npm start
```
