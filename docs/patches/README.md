# Merit.gg India Patch Update Logs & Release Process

This directory stores detailed per-version engineering patch logs for every **Merit.gg India** release.

## Patch Index

| Version | Date | Scope | Git Tag | Patch Log |
| :---: | :---: | :--- | :---: | :--- |
| **v4.0.0** | 2026-12-14 | Glicko-2 Ladder, Strict `403 BLIND_LOCKED` Tryouts, CSV Formula & VOD URL XSS Hardening Baseline (`17/17` PASS) | `v4.0.0` | [v4.0.0-hardened-baseline.md](./v4.0.0-hardened-baseline.md) |

---

## Mandatory Release & Version Control Workflow

1. **Bump SemVer (`MAJOR.MINOR.PATCH`)** across `package.json`, `server/package.json`, and `client/package.json`.
2. **Update Changelogs:** Add an entry to `CHANGELOG.md`, create `docs/patches/vX.Y.Z-<slug>.md`, update this index table, and update the root `CHANGELOG.md` fleet matrix.
3. **Verify (only when no game is running):**
   - `server`: `npm test; npm run build`
   - `client`: `npm run build`
4. **Commit & Tag:** `git commit -m "release(vX.Y.Z): <summary>"` + `git tag -a vX.Y.Z -m "Merit.gg India vX.Y.Z"`, then `git push origin main --tags`.
