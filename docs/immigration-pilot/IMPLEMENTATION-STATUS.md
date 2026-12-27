# Implementation and verification

Start with the [client handover](CLIENT-HANDOVER.md) for the double-clickable Intel Mac application. Use [the demo guide](RUNBOOK.md) to try the workflow. The [architecture audit](ARCHITECTURE-AUDIT.md) and [inventory](SOURCE-INVENTORY.tsv) describe the earlier source snapshot. The [implementation brief](GPT-6.2-SOL-IMPLEMENTATION-PROMPT.md) defines the acceptance scenario.

## Delivery checklist

- [x] Reconcile SQLite login columns and username index after migrations. Use the same repair in tests, desktop and CLI. Split setup and synthetic fixtures. Check readiness independently from liveness.
- [x] Check verified identity and account association. Limit administrative grants to explicit assignments. Keep authentication material out of administrator responses. Handle duplicate and interrupted Stripe events.
- [x] Add default-off business workspace controls, assignment roles, revision checks, confirmed checklist versions, scoped evidence storage, discrepancy decisions, reminder approvals, audit events and review pack snapshots.
- [x] Add a signed-out upload portal, synthetic samples, deterministic document extraction, immutable originals, guarded Drive storage and a separate test inbox. The case workflow makes no AI calls.
- [x] Add a local demo launcher, host-only or desktop-only authority selection, nonpublishing CI jobs, source and desktop distribution checks, browser automation, HTTP isolation tests and operating instructions.

- [x] Refresh landing, sign-in, password recovery, profile, preferences, the workspace directory, shared navigation, case review and upload views. Remove remote fonts and make optional 3D rendering demand-driven. Use the grid by default.
- [x] Require a second eligible administrator before self-removal. Withdraw stale-origin downloads and offer fresh export. Require an audited manual review after uncertain delivery. Preserve prior attempts and require a new approval.
- [x] Build a separate Intel Mac demo that launches the synthetic web app locally, uses an isolated upload window and keeps its own persistent data.

## Test record

Execution on Intel macOS, Node 24.15.0 and Prisma 6.19.3. Tests use temporary databases, fixture accounts and controlled transports. The standalone demo runs on loopback. No production service was deployed.

| Command or group | Observed result |
| --- | --- |
| `npm run install:ci` during audit, then `npm ci --ignore-scripts --prefer-offline --no-audit --no-fund` and `npm ci --prefix desktop` | Locked dependencies installed. Generated Prisma explicitly. The standalone Electron download needed a separate checksum-verified official release archive. |
| `prisma validate`, `npm run db:generate`, `npm run test:bootstrap` | Passed. Fresh, empty, legacy, repaired, repeated and interrupted migrations, duplicate usernames, data preservation, restore, readiness, integrity and zero schema drift. Includes the two forward pilot migrations. |
| Firebase emulator with project `demo-nexus-auth` and `npm run test:auth` | The isolated identity, session restart, logout and disabled-account tests passed. Local password and business restart coverage also lives in the standalone HTTP suite. |
| `npm run test:workspaces`, `npm run test:security`, `npm run test:approvals` | Passed 12, 23 and 10 checks respectively. |
| `npm run test:oauth`, `npm run test:oauth-desktop`, `npm run test:connector-security`, `npm run test:trust` | Passed 7, 7, 6 and 19 checks respectively. |
| `node --import tsx scripts/verify-product-profile.mjs` and `NEXT_PUBLIC_NEXUS_PRODUCT_PROFILE=legacy npm run test:real-estate` | Core profile passed. All 49 legacy checks passed after explicitly isolating the fixture. An initial test reached the local Ollama fallback with synthetic content. The final test asserts zero provider HTTP requests. |
| `npm run test:reserved-identity`, `node --import tsx scripts/verify-subscription-and-admin.mjs` and `npm run test:stripe-events` | Passed. Includes login identity, response filtering, replay, rollback, delayed failure and ambiguous side-effect tests. No live Stripe events. |
| `node --import tsx scripts/immigration-evidence.mjs` | Passed. Parsed genuine fixture bytes, verified page attribution, tested amount, period, name, basis and unreadable variants, local file integrity and restart. Scanner outage and mocked Drive denials, timeouts and duplicate recovery passed. |
| `npm run test:immigration` | Passed. Roles, grant scope and expiry, concurrent duplicates and conflicting operations, failed storage recovery, manual review, 3/3 readiness, stale revision, pack withdrawal, reminder cancellation, inbox retry and mocked WhatsApp signature, delayed events and template binding. |
| `node scripts/verify-distribution.mjs` and `npm run test:runtime-repair` | Passed offline distribution checks and 16 runtime-repair checks. |
| `npm run typecheck` | Passed after correcting browser error-response narrowing. |
| `npm run build` and `npm run desktop:prepare` | Core production compilation, TypeScript, page generation, tracing, bundling and the private-data scan passed on Intel macOS. |
| `NEXUS_DEMO_STANDALONE=1 npm run test:immigration-http` | Passed. Actual cookie login and logout, rejected origins, scoped upload, file size, private evidence, denied staff, grant revocation, business and personal workspace persistence through restart. |
| `NEXUS_DEMO_STANDALONE=1 npm run test:immigration-browser` | Passed in Chromium with separate applicant and staff contexts. Included keyboard and mobile checks, incorrect and corrected salary, citations, 3/3 verification, ZIP contents, restart, pack invalidation and exactly one approved inbox receipt. |
| `NEXUS_DEMO_STANDALONE=1 npm run test:interface` | Passed on Chromium with GPU and WebGL disabled, reduced motion and simulated 2× CPU slowdown. Tested narrow and desktop views, workspace navigation, grid fallback, profile save and reload, public entry, and the password recovery form. No live password reset. |
| `npm run test:immigration-preflight` and `npm run preflight:immigration` | Offline fixture suite passed. The local machine failed hosted configuration preflight as expected. No provider was contacted. |
| Mac package and `npm run desktop:smoke` | Standard Intel application passed 18 first-start and 15 restart checks in a temporary test profile. An earlier first-launch preview check failed despite durable data. The revised test isolates connections, verifies the actual upload receipt and reports each phase separately. Commercial activation was not exercised. |
| `npm run desktop:demo:mac` and `npm run test:desktop-demo` | Passed on the packaged application. Auto-login, isolated applicant upload, mismatch, correction, verification, three-file review ZIP, relaunch and private preview of version two. Only disposable fictional cases. |

## Quality and distribution

The full repository ESLint check returned 1,029 errors and 291 warnings across 905 checked files. Of the errors, 874 involve explicit `any` types. The audited starting snapshot had 1,051 errors and 314 warnings. The immigration modules and tests, new Mac demo shell, interface and native demo test scripts, workspace directory, NexusApp, scene, landing, sign-in form and account editor passed the scoped lint review. The repository-wide lint gate is still red.

Only the Intel macOS evaluation package was exercised. The native demonstration and standard commercial desktop have different entry points and separate storage. No Apple signing or notarization was performed. A successful local build and simulated low-power Chromium are insufficient to claim support for every processor, graphics driver or operating system. Real GPU rendering and all legacy feature screens have not been verified individually.

## Release limits

The case list is illustrative and limited to individual EP holders preparing for PR. Attachments in the synthetic demo are digest-allowlisted samples. No real malware scan is claimed. There is no automatic OCR, government filing, production email sender or automatic WhatsApp resend on uncertain acceptance. Reviewers must inspect originals. The private storage journal and database must be backed up together. Browser tests cannot establish that a consultant can complete the workflow uncoached.

No live Google Drive write, Meta delivery, public intake, real Stripe charge, production Firebase account, licensed commercial first run, cross-platform CI execution or human acceptance test was authorized or demonstrated. Keep real documents and delivery disabled until the [operating prerequisites](RUNBOOK.md) and outstanding release checks are satisfied.
