# desktop/ — Electron shell for NEXUS AI OS

Packages the Next.js application in this repository as a desktop app without changing it.
User-facing instructions are in `desktop/docs/README.md` (copied to `dist/README.md` with every
release); the per-release test record is `desktop/docs/BUILD_REPORT.md`.

## How it works

```
NEXUS AI OS.exe / .app / AppImage
└─ Electron main process (desktop/main.js)
   ├─ ensures userData/runtime/<buildId>/   ← writable copy of resources/nexus-app (Next standalone output)
   ├─ loads or creates userData/secrets.enc ← 4 random server secrets, OS-keychain encrypted
   ├─ runs prisma/migrations through the app's own Prisma engine (lib/migrate-child.cjs)
   ├─ adds User.username / User.passwordHash + rebuilds the username index (lib/db.js)
   ├─ spawns  <this executable> server.js  with ELECTRON_RUN_AS_NODE=1 (lib/server.js)
   │    env: PORT, HOSTNAME=127.0.0.1, DATABASE_URL=file:<userData>/nexus.db, the 4 secrets
   ├─ first launch: ui/first-run.html creates the local owner account (isAdmin=1) and asks, unticked,
   │    whether to send anonymous usage steps (saved in the UsageTelemetry row, lib/db.js)
   └─ BrowserWindow → http://localhost:<port>/app
```

- `.next/standalone` (built by `npm run build`, `output: "standalone"` in `next.config.ts`) is shipped
  as `resources/nexus-app`. `desktop/scripts/prepare-standalone.mjs` copies `public/` and `.next/static`
  into it, deletes `.env*`, `prisma/*.db*`, `data/`, `public/artifacts/`, scans every text file for
  the values in the local `.env` and for secret patterns, and refuses to continue on any hit.
  `desktop/scripts/after-pack.cjs` copies the result into the packed app (electron-builder's own
  `extraResources` copier silently drops a root `node_modules` folder) and verifies the Prisma
  client and server files are present and no `.env` or database travelled along.
- The install location is read-only on macOS and Linux and the app writes relative to its working
  directory (`data/`, `public/artifacts`, `.next/cache`), so the bundle is copied once per build id
  into the user's data folder (`lib/runtime.js`). Upgrades carry `data/` and `public/artifacts` over.
- `prepare-standalone.mjs` writes `nexus-bundle-manifest.json` as its last step: the path and size
  of every file that ships (`lib/bundle-manifest.js`). At every launch the app checks the installed
  bundle against it and, while the installer is still writing files, shows "Finishing the update…"
  and waits up to 2 minutes instead of copying a half-installed bundle. The runtime copy is checked
  against the same list: missing or wrong-size files are copied again, and `.nexus-ready` is written
  only when the copy matches. An unfinished copy is completed in place, never deleted, and user
  content (`data/`, `public/artifacts`, AI settings, databases) is never removed or overwritten.
  Bundles without the list (before 0.1.27) start the old way. `npm run test:runtime-repair` covers it.
- Automatic updates (Windows installer only): `lib/updater.js` uses `electron-updater` (pinned in
  `desktop/package.json`) with the GitHub feed in `electron-builder.yml`. The build writes `latest.yml`,
  the `.blockmap` and `resources/app-update.yml`; it never uploads. `npm run test:auto-update` covers
  the logic; `desktop/docs/RELEASE-STEPS.md` lists the files every release must upload.
- `prisma/schema.prisma` lists `binaryTargets` for Windows, macOS (x64, arm64) and Debian/Ubuntu
  (x64, arm64) so the generated client works on each platform. CI builds each platform natively
  (sharp and other optional native packages are platform-specific).
- Migrations are applied with `@prisma/client` `$executeRawUnsafe`, statement by statement, and
  recorded in `_prisma_migrations` with the same checksum Prisma uses, so `prisma migrate deploy`
  stays compatible with the database. Node's own SQLite is used only for the account bootstrap.

## Commands (run from the repository root)

| Command | Purpose |
|---|---|
| `npm run build` | Next.js production build (standalone output) |
| `npm run desktop:prepare` | prepare + secret-scan `.next/standalone` (run by the build commands) |
| `npm run desktop:dev` | run the shell against `.next/standalone` without packaging |
| `npm run desktop:build:win` | Windows NSIS installer + portable exe → `dist/windows` |
| `npm run desktop:build:mac` | macOS dmg + zip for x64 and arm64 → `dist/macos` (macOS host only) |
| `npm run desktop:build:linux` | AppImage + deb → `dist/linux` (Linux host only) |
| `npm run desktop:smoke` | Launch the packaged app twice using a temporary profile. Check the local owner, business workspace, case, synthetic PDF upload and page preview after relaunch. |
| `npm run desktop:icon` | regenerate `desktop/build/icon.png` from `public/nexus-mark.svg` |

Environment variables for the shell (all optional): `NEXUS_DESKTOP_USER_DATA` (data folder
override), `NEXUS_DESKTOP_APP_DIR` (bundle location in dev), `NEXUS_DESKTOP_RUN_IN_PLACE=1` (dev:
skip the runtime copy). Run smoke checks through `npm run desktop:smoke`. The launcher creates
a disposable profile with a marker checked by the shell before startup. To keep reports outside
`dist`, set `NEXUS_SMOKE_OUTPUT_DIR` to a fresh output directory.

## Singapore case pilot

The desktop feature defaults to off. Run the normal licensed app with
`NEXUS_IMMIGRATION=on`, `NEXUS_CASE_REMOTE=off`, `NEXUS_CASE_STORAGE=local`,
`NEXUS_CASE_SCANNER=fixture` and `NEXUS_CASE_DELIVERY=inbox` for a same-device demonstration.
Use a synthetic profile and the included documents only. Keep license setup and sign-in unchanged.
The fixture scanner checks the supplied files against a fixed list of hashes. It offers no malware scan.
No applicant message leaves the local test inbox.

1. Sign in as an eligible owner or administrator. Create or open a business workspace.
2. Open its settings, then **Immigration case settings**, **Enable immigration** and
   **Enable workspace access**. Assign case staff in the case itself.
3. Confirm the proposed checklist. Open an upload link to start a separate sandboxed window
   with a temporary browser session. It cannot access staff APIs.
4. Links work only on this computer while the app runs. Revoke and reissue them and export a
   fresh review pack if the desktop port changes. Disable workspace access to revoke upload links.

For a configured remote pilot, set `NEXUS_IMMIGRATION=on`, `NEXUS_CASE_REMOTE=on` and
`NEXUS_CASE_ORIGIN` to the approved HTTPS origin without a path. Choose **File → Open hosted
cases in browser…** and sign in there. Local case functions are disabled in this mode.
Keep hosted service credentials and applicant data on the authorized server. No desktop port
forwarding is needed.

For backup or recovery, quit the app completely and keep the entire private desktop data
directory together. Include `nexus.db`, SQLite sidecar files, `case-files/` (including any
provider ID journal) and `secrets.enc`. Store the backup securely. Verify a restore on a separate
profile under the same OS account with keychain access, checking sign-in and the same document
version after relaunch. Keep the original profile intact until recovery is verified.
The smoke runner uses disposable data and exercises persistence. A normal licensed launch,
hardware-specific keychain recovery and a provider-backed restore require separate verification.

## CI

`.github/workflows/desktop.yml` builds and smoke-tests Windows x64, Linux x64 and both macOS
architectures on pull requests, pushes to the `desktop` branch and manual dispatch. It uses
synthetic Firebase identifiers and unsigned builds. Build commands specify `--publish never`.

## Updating to a new application drop

1. Install the new source as usual (keep `next.config.ts` `output: "standalone"` and the
   `binaryTargets` line in `prisma/schema.prisma`).
2. `npm ci && npm ci --prefix desktop && npm run build && npm run desktop:build:win && npm run desktop:smoke`.
3. Push the `desktop` branch for the macOS and Linux builds.
4. Bump `version` in `desktop/package.json` so installers get a new file name.

## Things the shell deliberately does not do

- It sends no usage data unless the owner ticks "Help improve NEXUS: send anonymous usage steps (no
  names, files, messages or keys). You can change this in Settings → Privacy." (first run, Getting
  started or Settings). Then the app (`lib/nexus/telemetry/`) posts only step names (installed,
  ai_ready, first_task, tour_step 1-4, returned_week2), the app version, the time and a random
  telemetry id to `<NEXUS_LICENSE_SERVER>/api/telemetry`. The id is 32 random bytes made when consent
  is given and made afresh each time it is switched on again; the device id the license server knows
  is never sent and the id is not derived from it, so the two cannot be joined.
- Build audits compare local secret values against packaged files. The desktop runtime creates
  server secrets per installation and uses operator-supplied connector credentials at runtime.
- Desktop and CLI database bootstrap share the guarded login-column and username-index
  repair in `desktop/lib/db.js` after applying versioned migrations.
