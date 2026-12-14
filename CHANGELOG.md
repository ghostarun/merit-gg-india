# Changelog — Merit.gg India (Esports Scouting, Glicko-2 & Blind Tryouts)

All notable changes to **Merit.gg India** (`merit-gg-india/server`, `merit-gg-india/client`, `merit-gg-india/discord-bot`) are documented in this file.

This project follows [Semantic Versioning](https://semver.org/) (`MAJOR.MINOR.PATCH`) and [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Detailed per-release engineering patch logs live under [`docs/patches/`](./docs/patches/README.md).

---

## [Unreleased]

- Replace placeholder/demo tournament entries with authentic Indian OW2/Valorant PUG & scrim workflows (Discord scrim import, quick roster balancing, VOD timestamp notes).
- UI redesign pass moving to a serious esports scouting aesthetic.

---

## [4.0.0] — 2026-12-14

**Patch log:** [`docs/patches/v4.0.0-hardened-baseline.md`](./docs/patches/v4.0.0-hardened-baseline.md) · **Git tag:** `v4.0.0` · **Baseline commit:** `67aa4a5`

### Added
- **Backend & Security (`server/src/`):** SQLite-backed Glicko-2 ladder (`glicko2.ts`), strict `403 BLIND_LOCKED` blind tryout anonymity enforcement (`tryoutService.ts`), CSV formula injection defense (`export.ts`), strict `http:`/`https:` VOD URL XSS validation (`api.ts`, `database.ts`, `BlindTryoutModule.tsx`), collision-free tryout codes, and atomic reviews.
- **Client & Discord Bot (`client/`, `discord-bot/`):** Scouting dashboard, PUG solver, veto engine, bracket engine, and Discord bot scaffolding.
- **QA:** `17/17` automated tests PASS, Headless Chrome CDP verified `0` console errors & strict blind lock.
- **Governance:** Established `CHANGELOG.md` and `docs/patches/` release workflow.
