# Nexus Workforce 0.1.38 architecture audit

**Decision — Keep the existing application and fix startup first. Hold live applicant data.** Nexus already has workspace services, persistent records, human approvals and a desktop runtime. The Singapore case journey is absent. The fastest credible proof is one synthetic case with persisted files, page-linked evidence, a cancelled reminder and an inspectable export. A consultant must be able to repeat it after a restart.

[Implementation prompt for GPT‑6.2 Sol](GPT-6.2-SOL-IMPLEMENTATION-PROMPT.md) · [Source inventory with lint counts](SOURCE-INVENTORY.tsv) · [Execution evidence](#execution-evidence)

## Three decisions that change the build

1. **Fix login before redesign.** All 36 migrations applied to an empty SQLite file. The built web server returned 200 for health and 500 for sign-in because the login columns were absent. Electron repairs its copy after migration. Several web test suites add missing columns themselves. Green checks from those paths cannot certify web setup.
2. **Keep the demo local and make remote intake a separate release gate.** A loopback server can demonstrate an upload from a signed-out session on the same computer. It cannot serve an applicant's phone over the internet or reliably process messages while the laptop is off. For remote work, run the same case service on a protected HTTPS host with persistent storage. Give it sole authority over those cases.
3. **Build a case boundary inside Nexus.** Workspace membership, shared document search and a general approval queue are too broad for this work. Carry workspace, case, current file version, authorized actor and action through every decision. Keep raw case data out of general chat, search, notifications and telemetry.

These are architecture recommendations. The two Singapore documents were treated as a proposed pilot brief and a candidate file map. They do not establish consultant approval, access to providers, a delivery date or legal requirements. No changes to the application or live environment were requested or made.

## Scope and method

The supplied directory is a source snapshot without Git history. Audit baseline on 26 December 2026, excluding Finder metadata, installed dependencies, generated outputs and these audit documents.

| Scope | Observed |
| --- | --- |
| Files inventoried | 947 files, including 843 JavaScript and TypeScript files totaling 159,627 lines, including scripts and declarations |
| Application | 200 files in `app/`, 143 in `components/`, 344 in `lib/` |
| Surface | 38 page files and 122 Route Handlers in `app/`, including 93 under `app/api/workspaces`. 185 exported HTTP methods |
| Persistence | 74 Prisma models, 36 SQL migrations, SQLite, plus separate file-backed stores |
| Operations | 43 desktop files, 124 scripts, 57 npm test commands and one desktop workflow |
| Traceability | Root lockfile SHA-256 `9dd17d6d32edde3998b4df39854a282298573fcdcf6f799daa854f4bae68c3a5` |

The inventory records every original file, its subsystem, size, declared route methods and lint counts. A blank lint field means ESLint did not report that file. Zero means checked without that class of finding. Review combined a repository-wide inventory and static checks with manual tracing of startup, identity, workspaces, UI, AI, documents, integrations, jobs, billing and release paths. Selected runtime checks used isolated copies. This is an architecture and readiness audit. It does not claim line-by-line manual verification, a penetration test, a legal opinion or certification of every provider, route and platform.

## How the product fits together

| Area | What exists and what to do with it |
| --- | --- |
| Runtime | `package.json:6–22`, `next.config.ts:25–33`, `lib/auth/db.ts:1–17` define the active Next.js 16.4.6, React 19, Prisma 6.19.3 and SQLite stack. The build uses webpack and standalone output. Keep it. `README.md:1–35` and `PROJECT.md:9–16` describe earlier Vinext/5173 flows. Root development uses Next on 3000. D1, Drizzle, examples and starter tooling are outside the case persistence path. |
| Identity and plans | Hosted Firebase sessions and local passwords converge in `lib/auth/server.ts`. Subscription checks sit in `lib/auth/subscription.ts` and workspace authorization. Admin UI, Stripe and Electron licensing are separate concerns. A successful web login cannot prove desktop licensing or paid checkout. |
| Navigation | `app/page.tsx` renders the landing page. `app/app/page.tsx:8–17` and `components/nexus/NexusApp.tsx:155–179` prefer Personal. `app/app/w/[workspaceId]/page.tsx` handles an explicit selection. `lib/nexus/seed.ts:73–97` drives home shortcuts. Add a server-authorized consultant entry at the explicit workspace, including the mobile path and `WorkspaceSubpageHeader.tsx`. |
| Existing verticals | Real Estate provides the closest pattern for typed handlers, rules, dashboards, synthetic fixtures and follow-ups. See `app/api/workspaces/[workspaceId]/real-estate/route.ts`, `components/nexus/real-estate/` and `lib/nexus/real-estate/`. Preserve Property, Product Finder, Safety, trade packs and their profiles. Keep invoices, shopping, travel, HR, Boardroom, systems and other tools outside the first case flow. |
| Workforce | Agent catalogues and deployments live in `lib/workspaces/`. The command path spans `app/api/nexus/command`, router, orchestration, tools and the Zustand store. The legacy gateway execution and approval routes return 410. The active connector path is `lib/nexus/connectors/service.ts` and `pending-actions.ts`. Do not wire the pilot to retired routes, demo events or unrestricted agent execution. |
| Documents | Second Brain indexes workspace files on disk. The artifact store serves downloads by filename. Reuse bounded byte handling and `lib/nexus/office/ooxml.ts:33,172` for small ZIP/DOCX exports after testing. Keep case access, source facts and version history in a separate module. |
| Background work | `instrumentation.ts:10–31` starts process-local jobs for reels, briefs, product discovery, chat and folder watching. Use durable database jobs, leases and recovery for case side effects. Do not put applicant data into those existing feeds or Execution Lab. |
| Desktop | `desktop/main.js` prepares a local runtime and migrates SQLite. `desktop/lib/paths.js:23–34` puts the database in userData, separate from replaceable app files. Keep private file storage stable across upgrade. `desktop/lib/server.js:91–109` and `proxy.ts:24–59` constrain the server to this machine. Preserve those restrictions. |

## Proposed case design

Use one server module in `lib/nexus/immigration/`. Authorize before returning a view model. Thin workspace handlers and server pages should call the same commands and queries. Use the existing design system and keep the neural workspace available to users outside this pilot.

| Component | Data it owns | Invariant |
| --- | --- | --- |
| Workspace settings and assignment | Workspace grant, active member, case owner and named preparer/reviewer permissions | No case visibility through an unrelated workspace role. Staff who administer integration settings do not automatically gain all applicant records. |
| Case and checklist | Opaque ID, unique workspace reference, route, contact preference, linked staff and versioned confirmed requirements | Pending until confirmed. Denominator is applicable required items only. Received and Needs review do not count as verified. |
| Intake and storage | Short-lived upload grant, allowed item IDs, quarantined upload, immutable document versions, storage key and idempotency key | A retry returns the same result. No preview or receipt before validation, scan and durable storage. |
| Evidence and review | Current document pointer, page-linked facts, discrepancies, decision, author and time | Replacement invalidates dependent verification. Late results for a prior version cannot change the current decision. |
| Correspondence | Draft with approved content revision, grant, destination and outstanding items, durable outbox, provider attempts and callbacks | Cancel superseded drafts. Provider handoff and delivery are separate observations. |
| Review pack and history | Exported revision, manifest, staff-only original links, issue log, verified summary and non-sensitive events | Authorize every download. A replacement revokes stale server access. A downloaded file remains a dated snapshot. |

Home filters use distinct case IDs. A case can simultaneously lack a payslip and need judgment on an unreadable letter. Both filters should find it. The ready queue must exclude it until every applicable required item is verified, there is at least one required item and every blocking issue has a resolution.

## Findings and remedies

P0 blocks the stated milestone. P1 must be resolved before a shared or live pilot. P2 improves maintainability and release confidence. Findings marked “observed” came from an executed check. Other findings describe source behavior or the risk of reusing it.

### P0 · Reliable installation and login

**A1 — Database creation and migration drift. Observed.** On this Mac, deployment to a nonexistent SQLite file returned a schema-engine error. Pre-creating the file allowed all migrations to run. `prisma migrate diff` then found missing User.username, User.passwordHash and the username unique index on the real column. SQLite reported index column ID −2, an expression. A minimal User.id query succeeded while a login-field SELECT failed.

- `prisma/migrations/202610050001_auth_foundation/migration.sql:2–14` creates User. `20261020000000_baseline_nexus_os/migration.sql:2,25–26,489` uses CREATE TABLE IF NOT EXISTS and later creates the index. Existing tables do not gain those columns. `prisma/schema.prisma:69–70` and `app/api/auth/login/route.ts:47–58` expect them.
- `desktop/lib/db.js:25–51` contains a compatibility repair. `scripts/lib/test-db.mjs:22–30` and 16 independent verification scripts add columns manually. `scripts/verify-workforce.mjs:12–14` uses db push. `app/api/health/route.ts:7–12` only reads an ID.
- **Exit test** — One supported non-destructive bootstrap for a missing file, an empty file, a historical database and an already-repaired desktop database. Run it twice. Prove two accounts can sign in, duplicate usernames fail, existing records survive, the real index is present and schema diff is empty. Remove manual test patching. Never edit already-applied SQL to conceal drift.

**A2 — Setup changes secrets and seeds an incompatible account. Observed on a disposable fixture.** `scripts/clean-install.mjs:28–55,61–86,312–344` invokes rotation even with an existing environment, substitutes db push on failure, embeds and prints a fixed admin password and claims 25 models. `scripts/rotate-secrets.mjs:27–53` rewrites secrets and clears provider settings. Repeating setup risks losing access to encrypted settings. Its three-part 32-byte seed format disagrees with the two-part 64-byte verifier in `lib/auth/password.ts:7–22`. The seeded APPROVED status and missing expiry also do not satisfy the normal paid test in `lib/auth/subscription.ts:247–254`.

**Exit test** — Split safe installation from explicit rotation, use the canonical helper for synthetic fixtures, avoid reusable credentials, preserve existing keys and verify actual authenticated access. Rerunning setup must not replace a key, grant new privileges or duplicate seed records.

### P0 · Working consultant demo

**A3 — No immigration domain or workflow.** There is no immigration page, server service, scoped intake route, migration, case model or automated case journey in this snapshot. The proposed paths in the source map are additions. `lib/nexus/product-profile.ts:1–19,41–45` defaults to core. `prisma/schema.prisma:1617–1622` gives FeatureSwitch a global key. Broadening the default profile would expose unrelated industry features.

**Exit test** — A default-off grant per business workspace, an explicit case assignment, persistent checklist confirmation and staff verification must precede Drive or messaging. The same signed-in person must be able to switch back to Personal without any case data appearing there.

**A4 — Existing PDF evidence cannot support review.** `lib/nexus/second-brain/parsers.ts:114–145` pools text, can fall back to raw content and assigns pages by chunk length. `second-brain/store.ts:13–48,73–89` uses a workspace JSON index and workspace-wide content deduplication. The upload handler at `app/api/workspaces/[workspaceId]/second-brain/upload/route.ts:33–79` buffers files and selects a parser by extension. It does not provide an applicant-scoped link, a quarantine workflow or defensible page mapping.

**Exit test** — A real multi-page PDF with the amount only on page 2 must open there. A blank or ambiguous scan blocks automated acceptance. A duplicate retry cannot create a second original, while a corrected file preserves both versions and reopens review. Use private storage, size and content validation and quarantine. [OWASP file upload guidance](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html)

### P0 · Real records and remote operation

**A5 — Case authorization must survive every route.** `lib/workspaces/authorization.ts:34–65` checks subscription, active membership and suspension. It does not exclude archived workspaces. `lib/workspaces/workspace.service.ts:222–258` includes archived entries. Visible membership is not permission to read a case. `app/api/workspaces/[workspaceId]/members/route.ts:6–19` is a roster GET. `app/artifacts/[name]/route.ts:23–34` checks sign-in and filename without an ownership query.

**Exit test** — A single server policy must authorize active business workspace, feature grant, individual case assignment and operation. Use constrained queries for counts, document versions, previews, exports, assistant and workers. A disabled, unassigned or different-workspace actor cannot obtain the file or infer a case through counts. Removing an assignment revokes further access. Preserve normal archived-workspace restoration separately.

**A6 — Validate identity and AI provider scope before hosting.** `lib/auth/server.ts:99–148,209–228` can match by email and replace the stored UID. `lib/auth/subscription.ts:467–499` recognizes fixed identity strings alongside configured authorities. Treat verified linking and privileges as explicit administrative decisions. `lib/ai/store.ts:114–132` can fall back to a global or first configured workspace. `lib/ai/connection.service.ts:438–442,481–483,568–620` examines connections beyond the current workspace, including an unscoped database lookup. The local-only policy read does not load settings and `WorkspaceSettings` in `prisma/schema.prisma:253–273` has no aiPolicy field.

**Exit test** — A workspace with no consented model runs deterministic comparisons and template drafts only. A model configured in another workspace is never selected. Verify no outbound model call, general chat history, memory or tool execution for uploaded text. Keep case verification independent of generic UI defaults in `lib/nexus/store.ts:517–528` and artifact events in `lib/nexus/orchestration/service.ts:904–915`. These surfaces can mark verification true without a case reviewer.

**A7 — Remote links and provider callbacks need a reachable authority.** Electron starts a local process, picks a port and stops with the app. See `desktop/lib/server.js:21–33,91–114`, `desktop/main.js:61–70` and `proxy.ts:24–59`. Opening that listener to the internet would change the desktop trust model.

**Exit test** — Local links are clearly labeled as same-device only. Remote tests use one HTTPS origin, a persistent case database, private object storage and a durable worker. The desktop opens a separately authenticated hosted view when configured. A signed-out applicant can upload from another device and the host can handle a callback while Electron is closed. Do not promise offline sync or remote operation until that test passes.

### P1 · Providers and delivery

**A8 — Drive is a reader.** `lib/nexus/connectors/adapters/google/drive.connector.ts:27–41,122–171` defaults to read-only Drive access and offers search, list, metadata and supported file reading. OAuth authorization at `app/api/connectors/oauth/authorize/[connectorKey]/route.ts:45–49` uses adapter defaults. Generic workspace connection enumeration in `lib/nexus/connectors/service.ts:416–439` is an additional reason to separate the case storage connection from shared agents.

**Exit test** — Reconsent a dedicated test account for the least access that works with its intended folder. Evaluate the per-file grant and pre-generated IDs for safe retry of supported objects. Confirm parent, permissions, remote ID and integrity before reporting storage. Exercise a lost response, a revoked grant and repeat upload. Keep failed writes visible. [Drive scopes](https://developers.google.com/workspace/drive/api/guides/api-specific-auth) [Drive file creation and retry semantics](https://developers.google.com/workspace/drive/api/guides/create-file)

**A9 — General approvals can reveal sensitive payloads and replay stale drafts.** `lib/nexus/connectors/pending-actions.ts:118–146,170–226` persists input JSON, lists by workspace, atomically claims approval, then executes the stored input. The workspace approvals GET permits members and the decision handler requires OWNER or ADMIN. Other consumers include `lib/nexus/app-chat/chat.ts:382–412`, `lib/nexus/telegram-chat/chat.ts:76–80,254–304` and `lib/nexus/brief/sections.ts:150–151`. `lib/nexus/connectors/service.ts:674–699` writes truncated JSON and errors. Truncation cannot guarantee redaction.

**Exit test** — Keep the atomic claim and privileged approval. Add case assignment, a pinned revision, minimal opaque identifiers and a final state check in a single dispatcher. Prevent other approval surfaces from disclosing or running these actions. Invalidate a draft as soon as an item arrives. Two clicks, two workers or a crash cannot knowingly issue duplicate reminders. Mark uncertain handoffs for reconciliation.

**A10 — Provider acceptance and delivery are conflated.** `lib/nexus/connectors/adapters/whatsapp/whatsapp.connector.ts:23,85–108,166–189,213–233` pins a provider version, accepts limited template inputs and returns SENT on HTTP success with an optional message ID. `app/api/connectors/webhooks/[connectorKey]/route.ts:7–76` is a generic event recorder. It lacks verified WhatsApp status handling and uses a read before insert with a random fallback ID. `lib/nexus/real-estate/chat.ts:283–291` returns a manual WhatsApp link.

**Exit test** — Model draft, pending approval, approved, dispatching, accepted, sent, delivered, failed, cancelled and unknown separately. Authorize a test destination only. Require a valid provider ID and authenticated, account-bound events for real status changes. Prove duplicated and late callbacks cannot duplicate or regress state. Validate provider version and templates in a sandbox before enabling external delivery.

### P1 and P2 · Platform reliability beyond the case module

| Priority | Finding and evidence | Required response |
| --- | --- | --- |
| P1 | ESLint found conditional hooks after early returns in `components/nexus/ContextPanel.tsx:2164–2174` and `NexusBotExecutionPanel.tsx:177–204`. These are possible render failures when component state changes. | Move hooks above branches or split components. Test panel transitions and starting and stopping an execution. The lint finding alone does not establish a reproduced crash. |
| P1 | The Stripe route verifies the request signature. `lib/stripe/service.ts:438–511` checks for an event, runs effects, then records completion. Concurrent delivery or interruption may repeat effects. | Exercise duplicate and interrupted billing callbacks with fixtures. Introduce durable claims, idempotent effects and recovery. Keep billing changes separate from case delivery. No payment was attempted. |
| P1 | `desktop/lib/migrate-child.cjs:90–132` skips finished migration names, applies statements sequentially and then records completion. `desktop/lib/runtime.js:34–36` carries specific paths across builds. | Test interrupted updates, backups and restore. Keep private files outside build-specific directories. Never rely on changing old SQL or a fixed current working directory. |
| P1 | `scripts/package-clean-source.mjs:14–82` and `.gitignore:62` do not exclude all runtime data. Desktop preparation removes known data but writes installed-client OAuth configuration after scanning at `desktop/scripts/prepare-standalone.mjs:181–200`. | Keep private data external. Inspect final source archives and packages with canaries. Treat installed-client values as distributed to users. Keep confidential server credentials off the device. Check the secrets fallback at `desktop/main.js:426–434`. |
| P1 | `.github/workflows/desktop.yml:8–27,62–82` is branch/manual packaging CI with placeholder Firebase configuration, root install only and no lint/type/test gates. `desktop/docs/RELEASE-STEPS.md:33–35` calls for the desktop lockfile too. | Add PR checks and an explicit desktop dependency install. Verify emulator, packaged architecture, first run, restart, upgrade and signed release independently. Existing smoke mode bypasses ordinary first run and licensing. |
| P2 | Large panels mix UI and behavior. `AdminDashboard.tsx` exceeds 3,700 lines and `ContextPanel.tsx` exceeds 2,200. The old review describes version 0.1.0. | Add focused case components and typed services, with no wholesale UI rewrite. Reconcile operational docs and retire obsolete entry points only after tracing usage. Never import historical findings as current facts. |

## Execution evidence

Tests used isolated, disposable copies on Intel macOS with Node 24.15.0, npm 11.19.0, generated synthetic secrets and test-only Firebase identifiers. The source snapshot had neither installed dependencies nor local runtime configuration. Static checks and Prisma generation began once the required packages were unpacked, while native dependency compilation finished. Both lockfile installs ultimately passed. No user database or existing environment file was used.

| Check | Actual result |
| --- | --- |
| `npm run install:ci` and `npm ci --prefix desktop` | Passed. Root installed 1,640 packages with warnings, including native compilation. Desktop installed 16. |
| `prisma validate`, `npm run db:generate`, `npm run typecheck` | Passed with the locked Prisma 6.19.3 client. |
| `npm run db:migrate` | Absent file failed on this host. Pre-created empty file applied 36 of 36. `prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --exit-code` then returned **2** for schema differences. |
| `npm run setup` in two isolated bootstrap fixtures | **Failed twice**. With no file, migrate and fallback db push both returned a schema-engine error. With an empty file, User upsert returned **P2022, username missing** after migration. |
| Diagnostic setup after invoking the existing desktop schema repair on a copy | Setup printed success and returned zero. The real `verifyPassword` rejected the script's own seeded credential. `evaluateSubscription` returned `isAllowed=false` for that record. No credential was retained in this report. |
| Desktop migration helper under Node with a fresh SQLite path | Applied 36, skipped 36 on rerun. `ensureLocalAuthSchema` added two columns and a repeat call added none. Two synthetic local owners could be created. SQLite integrity check returned OK. This exercises helpers outside Electron. |
| `npm run lint -- --format json --output-file <temporary-file>` | **Failed**. 840 files checked, 205 with errors. 1,051 errors and 314 warnings. 885 errors were explicit any, 76 CommonJS imports, 42 state updates in effects, 3 conditional hook calls. Full per-file counts appear in the inventory. |
| `node --import tsx scripts/verify-product-profile.mjs`, `npm run test:nexus`, `test:runtime-repair`, `test:auto-update`, `test:security` | Passed as shipped. Runtime repair reported 16 checks, fake updater 73, security 23. The Nexus suite uses deterministic fixtures. |
| `npm run test:workspaces`, `test:approvals`, `test:real-estate` with legacy profile, `test:oauth-desktop`, `test:trust` | **All five failed as shipped** at the test helper's `npx prisma migrate deploy` step. None of those failures establish that the business assertions failed. |
| Diagnostic reruns of the same five | Copied only the test entrypoints and common helper, pre-created their empty temporary SQLite files and exposed migration output. Kept original application code, assertions and existing manual ALTER statements. All passed in that order with 12 workspace suites, 10 approval checks, 49 real estate checks, 7 desktop OAuth checks and 19 trust checks. These results cannot certify the unmodified bootstrap. |
| `npm run build` and `npm run desktop:prepare` | **Passed** with synthetic configuration. Next generated 30 static pages. Desktop preparation reported a 178.8 MB standalone bundle and 4,327 manifest files, without Google sign-in credentials. No local .env values were present for the scanner to compare. |
| Standalone server on loopback with the web-migrated database | **Failed sign-in**. `GET /api/health`, `GET /login` and a referenced JavaScript asset each returned 200. `POST /api/auth/login` returned **500**, no session cookie. Server error was `no such column: username`. |
| Standalone server with desktop settings, repaired database and synthetic owner | **Passed HTTP checks**. Login issued a session, `/api/me` and `/app` returned 200, creating a business workspace returned 201. Personal and Business appeared. Business page and sign-out returned 200. After a fresh process launch, sign-in, both workspaces, business page and sign-out succeeded again. This tests the server on loopback without launching a native window. |

**Boundaries of this evidence.** No live Google Drive, WhatsApp, AI provider, Stripe, hosted Firebase, license server or applicant data was used. Firebase emulator acceptance, native installer launches, the full test catalogue, real callback delivery, accessibility walkthrough and a real consultant session remain unverified. The current code has no DEMO-001 journey to exercise. None of the diagnostic changes were applied to the project.

### Reproducing the critical result

On an isolated copy, install dependencies, use a new private temporary directory, set `DATABASE_URL` to an absolute SQLite URL in it and run `npm run db:generate`. Try a nonexistent file and then a separate empty file. Never substitute an existing environment's database. Run the deploy, diff and the following read-only checks on the latter. The initial failure to create a nonexistent file was observed on this host. Its underlying cause was not isolated. The drift after deployment also follows directly from the migration SQL.

```sql
SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL;
SELECT name FROM pragma_table_info('User') WHERE name IN ('username','passwordHash');
PRAGMA index_info('User_username_key');
SELECT id FROM "User" LIMIT 1;
SELECT id, username, passwordHash FROM "User" LIMIT 1;
```

The clean result should contain both fields and a unique index on the actual username column. In this run the first query returned 36, the second returned no rows, the index returned `0|-2|`, and the final query failed. A deployment history count alone does not establish readiness.

## Delivery plan

Suggested roles below describe responsibilities. No team assignments or dates have been agreed.

| Order | Accountable role | Evidence required to advance |
| --- | --- | --- |
| 1. Installation | Platform engineer | One documented clean start and upgrade procedure. An ordinary eligible user signs in, creates a business workspace and returns after restart. No manual SQL and no changed secrets. |
| 2. Case and permissions | Backend engineer with frontend lead | Enabled business landing, assignments, checklist confirmation, active-only access, excluded workspace tests. The disabled experience is unchanged. |
| 3. Document review | Document engineer with consultant | Real, versioned uploads with private previews. Accurate page citations, human decisions and replacement invalidate stale results. No model key needed. |
| 4. Follow-up and pack | Integration engineer with QA | One pending reminder cancels after receipt. A separate approved test-inbox message is recorded once. A ready pack exports with verified facts and traceable evidence. |
| 5. Remote sandbox | Platform and integration engineers | Approved test Drive root, scanner and messaging account, reachable HTTPS origin, durable worker, replay tests and restore drill. Provider failures remain visible. |
| 6. Release | QA, product owner and privacy lead | Native first run and upgrade, signed package review, regression gates, uncoached walkthrough, checklist sign-off, retention and deletion including backups, incident handling and live-data decision. |

**First demonstration gate.** From a blank test account, confirm three items and receive two files. Only the payslip is missing. The draft requests that item only. The SGD 6,000 payslip cancels the draft and conflicts with the SGD 6,500 letter for the same period and pay basis. The reviewer opens each exact page, reviews a corrected version, records a resolution, verifies three items and exports the single ready case. A further replacement reopens it. This should work on one machine with visibly local integrations before requesting provider access.

**Pilot decisions.** Confirm who reviews and who can send, required checklist sources and revision dates, pay period definitions, test folder inheritance, preferred channel, stop rules, final pack format, hosting, provider selection and deletion periods. The three examples are synthetic. Validate any official template against [ICA's PR application guidance and checklist](https://www.ica.gov.sg/reside/PR/apply). Include protection, retention and transfer decisions in the organization's privacy review using [Singapore PDPC guidance](https://www.pdpc.gov.sg/-/media/Files/PDPC/PDF-Files/Resource-for-Organisation/Data-Protection-Obligations-under-the-PDPA.pdf). Nexus stops at preparation.

**Cutover and rollback.** Test a backup and restore of the database, file store and credential references together. Enable only the test consultancy. To pause, disable its grant, revoke upload sessions, suspend pending jobs, reconcile any in-flight provider requests and preserve history. Roll back binaries only against a compatible schema. Never erase cases to disable the feature. Track staff time, manual reminders, intake-to-review elapsed days and missed discrepancies using aggregate metrics without applicant content.
