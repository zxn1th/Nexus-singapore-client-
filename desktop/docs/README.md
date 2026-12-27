# NEXUS AI OS — Desktop builds

This folder contains the desktop packages of NEXUS AI OS (the `nexus-workforce` application)
for Windows, macOS and Linux, built from the `desktop` branch.

| Platform | Files | Built by |
|---|---|---|
| Windows x64 | `windows/NEXUS-AI-OS-Setup-<version>-win-x64.exe` (installer), `windows/NEXUS-AI-OS-Portable-<version>-win-x64.exe` (no install) | local machine and GitHub Actions |
| macOS (Apple Silicon and Intel) | `macos/NEXUS-AI-OS-<version>-mac-arm64.dmg`, `macos/NEXUS-AI-OS-<version>-mac-x64.dmg` (+ `.zip`) | GitHub Actions only |
| Linux x64 | `linux/NEXUS-AI-OS-<version>-linux-x64.AppImage`, `linux/NEXUS-AI-OS-<version>-linux-x64.deb` | GitHub Actions only |

`BUILD_REPORT.md` next to this file records exactly which builds were produced and tested, with
checksums and the automated test output. Read it before distributing anything.

## What the app is

The desktop app is the full NEXUS web application running locally:

- An Electron window (Chromium) shows the app.
- The Next.js server that powers it runs as a child process on `127.0.0.1`, port 3000 when free,
  otherwise a random free port. Nothing listens on your network interfaces.
- The database is a local SQLite file. AI provider keys that you enter in the app are encrypted
  in that database, exactly as in the web version.
- Every feature of the web build is included. The only hard-coded differences are listed under
  "Known limitations".

## Installing

### Windows

1. Run `NEXUS-AI-OS-Setup-<version>-win-x64.exe`. It installs per user (no administrator rights),
   lets you choose the folder, and adds a Start Menu and desktop shortcut.
2. Windows SmartScreen will warn that the publisher is unknown, because the build is **not
   code-signed** (signing needs a paid certificate). Click **More info**, then **Run anyway**.
3. The portable `.exe` needs no installation but unpacks itself into a temporary folder on every
   start, so it launches more slowly. Your data is kept in the same place either way.

Uninstall from Windows Settings → Apps. Your data folder (below) is kept.

### macOS

1. Open the `.dmg` that matches your Mac (`arm64` for Apple Silicon, `x64` for Intel) and drag
   **NEXUS AI OS** to Applications.
2. The app is **not notarized**. On first start macOS will refuse to open it. Either right-click
   the app and choose **Open**, then **Open** again, or run once in Terminal:

   ```bash
   xattr -dr com.apple.quarantine "/Applications/NEXUS AI OS.app"
   ```

### Linux

- AppImage: `chmod +x NEXUS-AI-OS-<version>-linux-x64.AppImage` and run it (needs FUSE 2, which most
  desktops have; otherwise run with `--appimage-extract-and-run`).
- Debian/Ubuntu: `sudo apt install ./NEXUS-AI-OS-<version>-linux-x64.deb`, then start
  **NEXUS AI OS** from the application menu or run `nexus-ai-os`.
- If no keyring is available (for example a headless session) the app says so in its log and
  stores its generated secrets with file permissions only. See "Secrets" below.

## First start

1. A splash window prepares the application files and checks your desktop license.
2. Create your local owner account with a display name, username, optional email and a
   password of at least eight characters. Keep the password in a secure place.
3. If prompted, sign in with that username and password. Desktop licensing remains separate.
4. Configure an AI provider under **Settings → Agent Keys** if needed. The case pilot works
   without an AI key.

If you lose the password, protect the full data folder and contact your administrator.
Deleting the database would remove account and case history.

## Where your data lives

| Platform | Data folder |
|---|---|
| Windows | `%APPDATA%\NEXUS AI OS\` |
| macOS | `~/Library/Application Support/NEXUS AI OS/` |
| Linux | `~/.config/NEXUS AI OS/` |

Inside it:

- `nexus.db` — the SQLite database for accounts, workspaces, case records and encrypted provider keys.
- `case-files/` — private case originals and the storage journal for the local case pilot.
- `secrets.enc` — the server secrets and, once imported, connector OAuth client credentials. See below.
- `connectors.env` — optional, see "Connector credentials". Imported and deleted at the next start.
- `config.json` — `preferredPort` (default 3000) and `serverStartTimeoutMs`.
- `runtime/<build id>/` — the working copy of the application. Files the app writes
  (`data/second-brain`, `public/artifacts`) live here and are carried over when you update.
- `logs/main.log` and `logs/server.log` — diagnostics. Review and redact sensitive information
  before sharing any excerpts.

File → "Open data folder" and "Open logs folder" in the app menu take you there.

## Secrets

The web version reads `SESSION_SECRET`, `NEXUS_CREDENTIAL_ENCRYPTION_KEY`, `ENCRYPTION_SECRET`
and `JWT_SECRET` from a `.env` file. The desktop app **ships no `.env` and no secrets**. On first
start it generates four random 256-bit values and stores them in `secrets.enc`, encrypted with the
operating system keychain (Windows DPAPI, macOS Keychain, libsecret/kwallet on Linux). They are
handed to the server process through its environment at each start. If OS keychain protection
is unavailable, the app warns in its log and stores the secrets with file permissions only.
Keep `secrets.enc` with the corresponding database and case files. Deleting this file makes
saved provider keys unreadable and signs everyone out.

The public Firebase web-app identifiers (`NEXT_PUBLIC_FIREBASE_*`) are compiled into the browser
bundle, as in any Firebase web app. They are not secrets.

## Connector credentials

API-key connectors (GitHub, Notion, Telegram, ...) take their key in the workspace Integrations
tab. OAuth connectors (Google Gmail/Calendar/Drive, Microsoft 365, Xero) need an OAuth client of
your own, and the server reads that client's ID and secret only from its environment. The desktop
app supplies them like this:

1. Create the OAuth client in the provider's console with the redirect URI
   `http://localhost:3000/api/connectors/oauth/callback/<connector key>` (keys: `google_gmail`,
   `google_calendar`, `google_drive`, `microsoft_365`, `xero`).
2. Create a file named `connectors.env` in the data folder (File → "Open data folder") with one
   `KEY=VALUE` per line. Supported keys: `GOOGLE_CONNECTOR_CLIENT_ID`,
   `GOOGLE_CONNECTOR_CLIENT_SECRET`, `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`,
   `XERO_CLIENT_ID`, `XERO_CLIENT_SECRET`. Other keys are ignored and named in the log.
3. Restart the app. It moves the values into `secrets.enc`, deletes `connectors.env`, and logs
   the imported key names (never the values). Repeat to replace a value.

Clicking "Connect Securely" opens the provider's sign-in and consent page in your **system
browser** (Google refuses to sign users in inside an embedded app window). After you click
Allow, the browser is sent to `http://localhost:3000/api/connectors/oauth/callback/...`, which
the NEXUS server completes on its own; the browser then shows the NEXUS login page, which you can
close. Back in the app, reload the Integrations page (View → Reload) to see the connection.

## Known limitations

- **Unsigned builds.** Windows SmartScreen and macOS Gatekeeper warnings are expected.
- **Port.** The build bakes `http://localhost:3000` as the app URL. If port 3000 is busy the app
  still works on another port, but OAuth-based connectors (Google, GitHub, ...) need their
  redirect URI registered as `http://localhost:3000/api/connectors/oauth/callback/<connector>`
  and so only work when port 3000 is available.
- **Stripe billing** is not configured (placeholder keys are not shipped). The local owner
  account has a permanent active subscription so no paywall appears.
- **Execution Lab** (bare-metal terminal/file execution) stays disabled (`EXECUTION_LAB_ENABLED=false`).
- **Firebase service account** is not shipped, so Firebase server-side features that need it
  (email verification policies, admin lookups) are inactive. Username/password sign-in does not
  need them.
- **Updates** (Windows installer, from 0.1.34): NEXUS checks the public release page about a minute
  after it starts and every 4 hours, downloads a new version in the background, and asks
  "NEXUS 0.1.x is ready. Restart to update." (Restart now / Later). After Later it installs when you
  quit NEXUS. Help > "Check for updates…" checks straight away. The portable copy, Mac and Linux
  update by hand: install the new package, your data folder is reused. Release steps:
  `desktop/docs/RELEASE-STEPS.md`.
- Closing the last window quits the app (and its server) on every platform, including macOS.

## Rebuilding from source

See `desktop/README.md` in the repository: `npm ci`, `npm run build`, then
`npm run desktop:build:win` / `desktop:build:mac` / `desktop:build:linux`, and
`npm run desktop:smoke` to run the automated end-to-end check against the packaged app.
