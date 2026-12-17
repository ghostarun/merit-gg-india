# MERIT.GG INDIA

**Zero-Politics, Strict Merit-Based Indian Esports Community, Blind-Tryout & Tactical Whiteboard Platform** (Overwatch 2 · Valorant · Marvel Rivals).

## Architecture
- **Backend (`server/`):** Node v26 native `node:sqlite` (WAL mode, zero native C++ addons) + Express 5 + TypeScript + Zod + Server-Sent Events (`/api/events`) serving the built SPA on `http://127.0.0.1:4248`.
- **Frontend (`client/`):** React 19 + Vite 6 + TypeScript + Tailwind CSS v4 + HTML5 Tactical Canvas.
- **Discord Bot (`discord-bot/`):** `discord.js` v14 scaffold (`!merit`, `!pug`, `!veto`, `!tryout`) wired directly to Merit.gg India's REST API.

## 5 Complete Modules
1. **Blind Merit Tryout Engine:** Strict anonymizer strips player handles, city/NRI status, and past org resumes from API responses until ≥3 independent reviewers lock 5-axis rubric grades (`Mechanics`, `Positioning`, `Comms/Timing`, `Ult Economy`, `Adaptability`).
2. **Glicko-2 Merit Ladder & Balanced PUG Team-Maker:** Authentic Mark Glickman Glicko-2 engine (`server/src/services/glicko2.ts`) + exact combinatorial role-aware 5v5/6v6 PUG splitter (`server/src/services/pugSolver.ts`) with live win probability & rating commits.
3. **Weekend Cup Bracket & Live Map-Veto Room:** 8-team Single-Elimination / Double-Elimination bracket with live score reporting that updates Glicko-2 automatically + interactive BO1/BO3 Map-Veto studio with countdown shot-clock.
4. **2D Tactical Whiteboard & Timestamped VOD Coaching:** HTML5 Canvas top-down arenas (`Ilios`, `King's Row`, `Ascent`, `Shin-Shibuya`), draggable hero/agent tokens, dive arrows, freehand pen, ult/smoke zones, 1-click PNG Playbook Card export, and SQLite-synced timestamped VOD notes.
5. **Discord Bot Scaffold:** Ready-to-run bot in `discord-bot/` plus in-app live simulator.

## Folder Structure
```text
merit-gg-india/
├── client/          # React 19 + Vite 6 + Tailwind CSS v4 SPA & tactical canvas
├── server/          # Express 5 + Node native node:sqlite (WAL) + Glicko-2 + Blind Tryouts
├── discord-bot/     # discord.js v14 scaffold (!merit, !pug, !veto, !tryout)
├── start-merit-gg.ps1
├── docs/patches/    # Per-release patch logs
├── CHANGELOG.md
└── LICENSE
```

## Setup, Build & Test (Windows PowerShell 5.1)

Requires **Node.js 22.5+** (for built-in `node:sqlite`).

```powershell
# Install & build server + client
Set-Location .\server; npm install; npm run build
Set-Location ..\client; npm install; npm run build
Set-Location ..

# Launch locally on http://127.0.0.1:4248
powershell -ExecutionPolicy Bypass -File .\start-merit-gg.ps1

# Run backend test suite (17 tests: Glicko-2, 403 BLIND_LOCKED, CSV & XSS defenses)
Set-Location .\server; npm test
```

## Changelog & License
- **Changelog:** [CHANGELOG.md](./CHANGELOG.md) · [docs/patches/README.md](./docs/patches/README.md)
- **License:** [MIT License](./LICENSE)
