# NEXUS release review

This review covers the local core application and selected optional modules. The tests use disposable identities and databases. They provide evidence for a local release candidate. Public distribution and production account access still require separate validation.

## Local verification for 0.1.38

- The production webpack build passed TypeScript and generated all 34 static pages. Desktop preparation scanned 4,320 text files and the packager inspected 4,619 files in the shell and server. The Intel Mac package uses the installed Electron 45.0.0 runtime.
- The packaged app passed 37 checks across two launches in a disposable profile. The first launch took 99 seconds to finish all checks and the second took 39 seconds. These times include the test actions. The account, case, grant records and original file survived relaunch. The smoke test uses a synthetic case and an isolated profile. Production license activation and account migration from an existing install remain unverified.
- The local Mac ZIP passed archive integrity testing. The app is unsigned and has not been notarized.
- The browser suite passed with 90 screenshots across 1280, 375 and 320 pixel layouts. It selected all 62 deployed agents, exercised the nine agent sections, paused and resumed an agent, and reloaded saved settings. The responsive checks included a command window opened on desktop and closed on a phone.
- The separate agent suite ran 62 model requests against a controlled HTTP endpoint and exercised two social calendar paths. It checked 40 real local tool returns. These counts overlap the browser selection test.
- The workspace suite passed 42 requests with four signed-in test accounts in two workspaces. The Firebase emulator suite passed sign-in, session persistence, account lock, expiry, request origin checks and password reset. No provider email was sent.
- Note creation, passage inspection, retrieval, empty search, upload, reload and deletion passed in the browser. The signed-out case portal and staff tests passed original-file recovery, grant revocation, review pack invalidation and restart. The local MCP connection and permission grant passed.
- All 13 opt-in Execution Lab checks passed with Python 3, Node and a local Chromium headless shell. A process in another workspace or run cannot be listed, inspected or cancelled through the tested runner methods.
- Lint passed with 21 unused-variable warnings. The browser suite verifies grid fallback when WebGL is unavailable. A separate Chrome run rendered the 3D workspace and switched back to the grid. Sustained frame rate and other device configurations remain untested.

## What the checks cover

| Area | Repeatable check | Scope |
| --- | --- | --- |
| Agent registry | `npm run test:agent-runtime` | Compares the catalogue with runtime IDs, exercises a local model endpoint and two social calendar paths, and checks real local tool results and failure states. |
| Agent controls | `npm run test:workspace-boundaries` | Exercises workspace and role checks, grant expiry, agent settings, private histories and concurrent credential writes using isolated accounts. |
| Command results | `npm run test:command-stream` | Interruptions, invalid frames, late results after cancellation, retry and evidence for displayed checks. |
| Second Brain | `npm run test:brain-storage`, `npm run test:page-import`, `npm run test:brain-folder` | Document replacement, reindex, recovery, page limits and folder sync. |
| Integrations | `npm run test:hub-panel`, `npm run test:mcp`, `npm run test:connector-security` | Local provider fixtures, tool grants, approval, audit and error handling. |
| Desktop | `npm run test:desktop-lifecycle`, `npm run test:desktop-storage`, `npm run test:runtime-repair`, `npm run test:auto-update` | Startup, shutdown, local storage, recovery and updater logic. |
| Browser | `npm run test:pilot` | Builds a local production server, checks the case portal and runs the interface suite in Chromium with synthetic data. |

Use the appropriate product profile for optional modules. The agent runtime check selects the legacy catalogue to include optional agents. The interface suite selects the deployed agents visible in the built product profile. A successful controlled response tests how the app handles a result. It cannot predict the quality of a specific provider's answers.

## Release conditions

- Run the production build and desktop preparation in a clean checkout. Use a dedicated test output directory. Desktop preparation removes local databases and runtime data from the generated standalone tree. Never point it at a running install.
- Keep the native Execution Lab disabled on shared or hosted installations. It launches local host processes when explicitly enabled. Working directories and filtered environment variables do not provide OS-level isolation.
- Keep Second Brain on private, persistent storage with one writer. Back up the database, files, index, and the relevant credential keys as a consistent set. Restore to a separate test location and verify search before moving traffic. Stop writes on a damaged or missing index.
- Verify sign-in and recovery with the target identity provider. Check each enabled integration in an authorized staging account, including consent, expired grants, revocation and rejected requests. Verify payment and webhook behavior in the provider's test environment.
- Run representative concurrent workloads, including machine restarts, slow providers, retries and full disks. Verify the target deployment's backups, monitoring and rollback procedures.
- Before distributing the desktop app, verify packaging, signing, notarization, first launch and updates for each supported OS and architecture. Verify the production build contains no test data or credentials.
