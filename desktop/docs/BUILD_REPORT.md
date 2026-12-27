# NEXUS AI OS desktop — build and test report

Date: 2026-10-25 · Branch: `desktop` · Application: nexus-workforce 0.1.0 (Rishi's final drop, commit `f346df6`,
plus model-id fix `4d27ee7`) · Desktop shell: 0.1.0 · Repository: https://github.com/karthikpandiyan10-ai/nexus-workforce (private)

Every statement below is labelled. **OBSERVED** = I ran it and saw the result on this machine or in CI logs.
**NOT TESTED** = not exercised. Nothing in this report is inferred.

## 1. What was built

| Item | Value |
|---|---|
| Electron | 45.0.0 (Node 24.22.0, Chromium 156) |
| electron-builder | 26.18.0 |
| Next.js build id | `F1wiB5eUXu-EffIUCv1oi` (CI-parity build: produced with no `.env` on disk, public `NEXT_PUBLIC_*` values passed as environment) |
| Prisma | 6.19.3, query engines for `windows`, `darwin`, `darwin-arm64`, `debian-openssl-3.0.x`, `linux-arm64-openssl-3.0.x` |
| Shell commit | `5affb23` (`40c98c6` implementation + `5affb23` packaging fix) |

### Windows (built and tested locally, OBSERVED)

| File | Size | SHA-256 |
|---|---|---|
| `dist/windows/NEXUS-AI-OS-Setup-0.1.0-win-x64.exe` (NSIS installer, per-user, unsigned) | 168.0 MB | `2777d8281f127354e16e3476dba7d888caf923d11dd13d8135115efffe598449` |
| `dist/windows/NEXUS-AI-OS-Portable-0.1.0-win-x64.exe` (portable, unsigned) | 147.2 MB | `d9be78f7f4ec7b130d911fdd85f413e3e575417647957599422978770a1d5f04` |

Unpacked application: 357 MB, of which `resources/nexus-app` (the Next.js standalone server) is 183 MB. Installed footprint after
setup: 530 MB (NSIS keeps an uninstaller and unpacked files). First launch copies the 183 MB bundle into the user's data folder
(15 to 18 s observed on this laptop), so budget roughly 720 MB of disk in total.

### macOS and Linux (built and smoke-tested on GitHub Actions, downloaded from run 40192808898)

I cannot build or run macOS or Linux packages on this Windows laptop. They are produced by
`.github/workflows/desktop.yml` (GitHub Actions, `macos-latest` and `ubuntu-latest`), which also runs the same automated
smoke test on each runner (section 5). Checksums are also in `dist/<platform>/SHA256SUMS.txt`.

| File | Size | SHA-256 (first 16) | Tested |
|---|---|---|---|
| `dist/macos/NEXUS-AI-OS-0.1.0-mac-arm64.dmg` | 180.4 MB | `173048446294f692` | the arm64 build passed the CI smoke test (16/16, 15/15) |
| `dist/macos/NEXUS-AI-OS-0.1.0-mac-arm64.zip` | 177.6 MB | `ddd0c2307e93d638` | same build as the dmg |
| `dist/macos/NEXUS-AI-OS-0.1.0-mac-x64.dmg` | 184.4 MB | `7c7c80e8b9378c4e` | NOT TESTED (built on the arm64 runner; Intel Macs not exercised) |
| `dist/macos/NEXUS-AI-OS-0.1.0-mac-x64.zip` | 181.6 MB | `65fcf44279291b5b` | NOT TESTED |
| `dist/linux/NEXUS-AI-OS-0.1.0-linux-x86_64.AppImage` | 195.3 MB | `2f3f90197b9e2d7b` | the unpacked x64 build passed the CI smoke test (16/16, 15/15); the AppImage itself was not launched |
| `dist/linux/NEXUS-AI-OS-0.1.0-linux-amd64.deb` | 155.6 MB | `c44b6ac50a71f8f7` | NOT TESTED as an installed package |

Both CI smoke runs also produced screenshots (`dist/macos/smoke/`, `dist/linux/smoke/`): first-run window, login page and the
signed-in app shell, confirming the embedded server renders the app on each platform.

## 2. Secret handling (OBSERVED)

- The repository `.env` was never read by the shell and never copied into a package. `next build` *does* copy `.env` and
  `prisma/nexus.db` into `.next/standalone` (see section 6); `desktop/scripts/prepare-standalone.mjs` deletes both, then scans
  every text file of the bundle (3,965 files, 173 MB) for the values of the 5 secret-bearing `.env` entries and for
  10 credential patterns, and aborts on any hit. The final bundle scan reported 0 findings.
  A self-test with a planted `.env` value and a planted PEM body confirmed both are detected.
- `desktop/scripts/after-pack.cjs` refuses to package if `.env` or `prisma/nexus.db` is present in the copied bundle, and
  the app re-checks at every launch (smoke step "bundle contains no .env or database files": PASS).
- Server secrets (`SESSION_SECRET`, `NEXUS_CREDENTIAL_ENCRYPTION_KEY`, `ENCRYPTION_SECRET`, `JWT_SECRET`) are generated per
  machine (4 × 256-bit random) and stored in `secrets.enc`, encrypted with Electron `safeStorage` (Windows DPAPI). Observed
  mode on Windows: `safeStorage`. They reach the server only through the child process environment.
- The only configuration compiled into the app is the public Firebase web config and `NEXT_PUBLIC_APP_URL=http://localhost:3000`.
- Every commit was checked with a staged-diff gate (same 5 `.env` values + patterns): 0 findings. A tracked-file audit of the
  repository found no `.env`, `.db`, service-account or key files. Two non-secret files I had believed excluded are tracked
  from earlier snapshots: `REVIEW-2026-10-17.md` (review notes, no credentials) and `START-NEXUS-WORKFORCE.cmd` (dev launcher).

## 3. Automated end-to-end test (OBSERVED, Windows, packaged app)

`npm run desktop:smoke` launches `dist/windows/win-unpacked/NEXUS AI OS.exe --smoke-test` twice against a fresh temporary data folder.
Results are in `dist/windows/smoke/smoke-result-1.json` and `smoke-result-2.json`.

Launch 1 (first run) — 16/16 passed, 31.7 s total:
bundle clean · runtime copied (18.3 s) · secrets created (safeStorage) · 8 migrations applied through the app's Prisma engine ·
`User.username`/`User.passwordHash` columns added, username index verified real · owner account created · duplicate username
rejected · weak password rejected · server healthy on port 3000 in 1.7 s · `GET /` 200 · `GET /login` 200 · `GET /api/me` 401
without session · wrong password 401 · `POST /api/auth/login` 200 with `nexus_session` cookie · `GET /api/me` with cookie returns
the user with `isAdmin: true` · screenshots of the first-run window, the login page and the signed-in app shell captured.

Launch 2 (relaunch) — 15/15 passed, 10.5 s: runtime copy skipped, secrets decrypted, migrations skipped (already recorded),
existing account found so first-run skipped, login and `/api/me` again successful, screenshots again captured.

The same two launches also pass in development mode (`electron desktop`) against the unpackaged standalone output.

Screenshots (`dist/windows/smoke/`): `01-first-run.png`, `02-login.png` (Rishi's login page served by the embedded server),
`03-app.png` (app shell signed in as the smoke account, "Personal Workspace", Admin badge).

## 4. Installer, GUI launch and uninstall (OBSERVED, Windows)

- `NEXUS-AI-OS-Setup-0.1.0-win-x64.exe /S` installed per user to `%LOCALAPPDATA%\Programs\NEXUS AI OS` in 131 s (exit 0),
  created the Start Menu and desktop shortcuts.
- Launching the installed `NEXUS AI OS.exe` normally (no flags, fresh data folder): splash shown with "Preparing application
  files" (`gui-01-splash-cropped.png`), migrations applied, server healthy on port 3000 after 1.9 s, first-run account window
  shown (`gui-02-first-run-cropped.png`). Log excerpt in `dist/windows/smoke/main.log` style output is in section 3 files.
- `Uninstall NEXUS AI OS.exe /S` exited 0 and removed the install directory.
- SmartScreen: the installer is unsigned. A warning ("Windows protected your PC") is expected on other machines; it did not
  block the silent install here. Code signing needs a certificate Karthik does not have; this is documented in `README.md`.

## 5. CI build and smoke test on macOS and Linux

Run: https://github.com/karthikpandiyan10-ai/nexus-workforce/actions/runs/40192808898 (workflow `desktop`, commit `5affb23`).
All three jobs ran `npm ci`, `npm run build`, the platform package script and the smoke test (OBSERVED in the job logs).

| Job | Runner | Result | Smoke test | Duration |
|---|---|---|---|---|
| windows | windows-latest | success | first run + relaunch PASS | 14 min |
| macos | macos-latest (Apple Silicon) | success | first run PASS (13.5 s, runtime copy 2.1 s, server healthy in 0.54 s), relaunch PASS (7.6 s), secrets mode `safeStorage` | 3.5 min |
| linux | ubuntu-latest under `xvfb-run` | success | first run PASS (10.7 s, runtime copy 2.4 s, server healthy in 0.56 s), relaunch PASS (7.4 s), secrets mode `safeStorage` | 4 min |

The macOS and Linux packages in `dist/macos` and `dist/linux` are the artifacts downloaded from this run (see the file
table below). I have not opened them on a real Mac or Linux desktop; the CI smoke test is the only evidence that they
start, migrate, create an account, serve the app and sign in. Gatekeeper and AppImage/FUSE behaviour on end-user machines
is NOT TESTED.

## 6. Findings in the application that affect packaging (for Rishi)

1. **Migrations never add `User.username` and `User.passwordHash`.** On a fresh database `prisma migrate deploy` succeeds, but
   the baseline migration's `CREATE UNIQUE INDEX "User_username_key" ON "User"("username")` runs before any column of that name
   exists. SQLite's double-quoted-string fallback (enabled in Prisma's engine) silently creates a unique index on the string
   constant `'username'`; the second user you insert then fails with `UNIQUE constraint failed`. The username/password login
   only works after `scripts/migrate-admin-user.mjs` adds the columns. The desktop shell performs that same `ALTER TABLE` and
   rebuilds the index on the real column (detected via `PRAGMA index_info`, `cid = -2`). Fix in the app: add a migration that
   adds both columns before the index, and change the baseline accordingly.
2. **`next build` copies `.env` and `prisma/nexus.db` into `.next/standalone`.** Anyone who ships the standalone output as-is
   ships the live secrets and the database. The desktop pipeline strips and scans them; the web deployment should too.
3. **`lib/config/site.ts` rejects loopback origins in production.** `getServerOrigin()` throws for `http://localhost:3000` when
   `NODE_ENV=production`; the app only works locally in production mode because `assertOrigin` catches the throw. The desktop
   shell therefore does not set `APP_URL`/`APP_ORIGIN`; request origin is used instead.
4. `NEXT_PUBLIC_APP_URL` is baked at build time, so OAuth connector redirect URIs are fixed to port 3000 (see README limitations).

## 7. Not tested / out of scope (NOT TESTED)

- AI provider connection, agent execution, file upload and Second Brain ingestion inside the packaged app: these need a real
  provider key, which is not available to this build process. The code paths are unchanged from the web build; the
  `data/second-brain` and `public/artifacts` folders are writable in the runtime copy.
- Google/Firebase sign-in, OAuth connectors, Stripe billing, email.
- Running on another Windows machine (SmartScreen prompt behaviour), Windows 10, ARM Windows.
- macOS Gatekeeper flow and Linux keyring fallback beyond what the CI smoke test covers.
- Auto-update: not implemented; updates are manual installs over the existing data folder.

## 8. Reproducing

```bash
npm ci
npm run build            # Next.js standalone (set NEXT_PUBLIC_* as in .github/workflows/desktop.yml if no .env is present)
npm run desktop:build:win   # or desktop:build:mac / desktop:build:linux on the matching OS
npm run desktop:smoke       # launches the packaged app twice and verifies first run + relaunch
```

## 9. Housekeeping notes

- Commits on this branch use the author identity git auto-detected on this laptop (Karthik's employer email), the same as the
  earlier snapshot commits. If that is not wanted on the personal GitHub account, set `git config user.email` and rewrite before
  sharing the repository.
- The secrets Rishi shipped in earlier zips should still be rotated (Firebase service account, session secrets, provider keys);
  none of them are in this repository or in any package.
