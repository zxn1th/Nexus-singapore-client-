# Nexus Workforce 0.1.38 deployment audit

**Hold production deployment.** The current local source ID is `d56a2c18ad81033d79df4780`. The existing workspace standalone bundle identifies older source `f0faf5e9a59620e1636e0e17`. Rebuild for the destination before release.

## Current review

A simulated Xero receipt with an incorrect date reproduced a false success. The connector now checks both the date and bank reference against the approved values. The regression suite passed after the change, including mismatched dates and references, concurrent approvals and reconciliation. The [Xero accounting schema](https://github.com/XeroAPI/Xero-OpenAPI/blob/master/xero_accounting.yaml) documents the JSON date format. Validate receipt fields in an authorised test organisation before enabling payment recording.

Both local preflights blocked startup with the default environment. These checks do not establish the state of a remote host. No production release or live provider operation was performed.

### Local results for 2 January 2027

Tests ran on Intel macOS with Node 24.15.0 and npm 11.19.0 in disposable copies of the working tree, including uncommitted files. The main build used fresh locked installs. Static and most individual checks used the workspace dependencies. The local source ID covers application build inputs. Keep the accompanying scripts and migration together with the source.

| Check | Outcome |
| --- | --- |
| Build and code quality | Root and desktop installs passed. Both npm audits returned zero known vulnerabilities. TypeScript, ESLint and the standalone production build passed. |
| Test inventory | All 80 individual npm suites passed directly or through the passing aggregate `npm run test:pilot`. Two optional checks for the actual Windows reel cleanup PowerShell script skipped on macOS. |
| Browser and identity | Core staff, applicant and worker journeys, mobile layouts, file replacement, approval recovery, invoice QR downloads and cancellation passed. Firebase Auth emulator checks included restart, revocation and password reset. |
| Profiles | Customer work passed for core and nine specialist profiles. Legacy navigation, routing, trust and trade pack tests passed. Specialist browser builds still require the CI matrix. |
| Hosted rehearsal | A separate core build with synthetic public settings passed the local HTTPS fixture, including origin checks, concurrent probes and storage loss. SQLite and encrypted settings restored to fresh paths and reached readiness in 5.633 seconds with a small test dataset. |
| Desktop | Unsigned Intel Mac demo and standard packages passed first launch and relaunch with disposable data. Signing, update delivery and other platforms remain unverified. |
| Packaging | The ZIP initially omitted both JSON templates linked by the pilot runbook. Added the exact filenames to the source list and tested that unrelated case JSON stays excluded. Distribution checks and targeted lint passed after the change. |

The working tree contains uncommitted changes. A checkout of the existing commit alone omits the new migration, Xero regression test and ICA review template. Use the complete reviewed source for CI and rebuild with the destination settings.

## Release gates

| Gate | Evidence and action needed |
| --- | --- |
| Hosted configuration | Local `npm run preflight:hosted` blocked. Set the real HTTPS origin and matching client URLs, independent session and credential keys, and matching Firebase client and service account. Provision private SQLite and data paths outside the release, migrate and bind the selected product. Rebuild and prepare with the intended public settings. Require a passing preflight on the destination. |
| Public deployment | Verify TLS, forwarded origin, session revocation, access boundaries, readiness and alerts through the actual proxy. Rehearse migration, rollback, and restoration of a consistent database, files and keys. Measure recovery time and capacity under expected load. |
| External providers | Validate enabled services in approved test accounts, including model quality, permission scopes, callbacks, retry behavior and reconciliation of uncertain outcomes. Synthetic Stripe events, connector responses and WhatsApp receipts do not prove delivery. Keep unverified integrations disabled. |
| Immigration and KSK | Local `npm run preflight:immigration` blocked. The pilot needs separate remote configuration, a private case root, working ClamAV and approved WhatsApp sandbox settings. Obtain consultant validation of the questionnaire and document rules, privacy and retention approval and incident procedures before real cases. The pilot ends at consultant review. |
| Distribution | Require the selected profile's clean CI build, browser tests and release acceptance. Validate signed installers, licensing and updates on each supported target before distribution. |

Follow the [hosted setup guide](hosted-setup.md), [35-point readiness checklist](production-readiness.md) and [pilot runbook](immigration-pilot/RUNBOOK.md). The checklist explicitly leaves data governance, questionnaire approval, backup restore, capacity, performance budgets and release acceptance open. Local passes do not close those gates.

## Historical verification evidence for 1 January 2027

The following passes apply to earlier builds. The initial source ID was `d76f729154b58c2915f08266`.

| Area | Result |
| --- | --- |
| Dependencies and quality | Both locked installs passed. Root and desktop npm audits reported zero known advisories. Type generation, TypeScript and ESLint passed. Static checks and most component suites used the existing dependency tree from a separate clean source export. The production build used freshly installed dependencies. |
| Core hosted simulation | Webpack production build and standalone preparation passed. The synthetic hosted launcher returned ready, rejected a foreign-origin write and reported unavailable after storage detachment. |
| Database and identity | Fresh, repeated, legacy and interrupted migration checks passed. Firebase Auth emulator tests passed for session cookies, ownership, archived workspace access, restart, disabled accounts, logout and password reset. |
| Customer work | Core and all nine specialist profiles passed the customer-work suite. Tests include assignment, due tasks, provider fixtures, approvals, duplicate handling, customer memory and forecasts. Only core was built and exercised in a browser locally. |
| Browser and HTTP | Staff and applicant journeys passed with synthetic uploads, review exports, restart, access revocation and invalidation after replacement. Worker tests passed for sign-in, narrow screens, chat, AI setup, cancellation, invoice QR downloads and approval recovery. |
| Product scope | Xero payment recording was added in a later build described below. Seven [trade packs](../lib/nexus/packs/) flag pending domain checklists. Execution Lab is disabled by default. Confirm the sales and release scope reflects these limits. |
| Offline interface | The first run on the hosted fixture blocked two Firebase Identity Toolkit requests from the account screens. A separate build without public Firebase settings passed the unchanged offline suite, including 320, 375 and 1280 pixel layouts, keyboard navigation and 62 agent selections. Keep the two builds separate. |
| Intel Mac desktop | After a download reset, the cached Electron 45.0.0 archive matched the package checksum. Both unsigned packages passed first launch and relaunch. The demo exercised KSK approval and export. The standard smoke test verified sign-in, private files, device storage and recovery. |

All 80 individual npm test scripts passed in their applicable environments after reruns. The 81st entry, `test:pilot`, is an aggregate. Its component checks ran separately across the two builds. The full aggregate was not run as one command. The additional distribution, evidence, product profile and synthetic hosted startup checks passed.

The current inventory contains 43 page files and 136 route handlers. This is a count of source files. The checks sample workflows and do not establish exhaustive coverage of every role, route, browser, device or failure condition.

## Regression checks corrected

- Setup progress must reject invalid workspace IDs on both reads and writes. The obsolete test expected a rewritten filename.
- Core home navigation uses Chat and Agents. Legacy uses Invoices and Shopping list. Both layouts passed 76 checks each.
- The site safety coordinator is available in site-safety and legacy. The route falls back to General in core. All three routing runs passed.
- The full seven-pack fixture requires legacy. Its 12 checks passed with that profile.

The [quality workflow](../.github/workflows/quality.yml) now runs these regression suites. The workflow YAML parsed locally. A hosted CI run remains outstanding.

## Follow-up release changes

The follow-up source build ID is `7003300205e7f300843ea3b5`. The full aggregate `npm run test:pilot` passed as one run on this source, including HTTP, applicant, interface and worker browser checks. All nine specialist customer-work suites passed again. Targeted Stripe, integration hub, KSK, immigration preflight, distribution and lint checks passed. The dependency audits again reported zero advisories.

Hosted preflight now checks the bundle manifest for missing or wrong-size files. The hosted fixture runs through a local HTTPS proxy and rehearses restoring the SQLite database and encrypted settings into a clean location. The CI profile matrix runs that fixture for core and specialist builds. Hosted Stripe supports an explicit test mode that requires matching sandbox keys. Production still defaults to live keys for configured Stripe billing.

The [ICA review template](immigration-pilot/ICA-PR-EP-REVIEW.json) is for a salaried individual Employment Pass applicant. The [runbook](immigration-pilot/RUNBOOK.md) records its official sources and how the consultant can tailor and approve it. Invalid or mismatched saved case templates now block the workflow. Xero supplier payment copy identifies the proposal and its limits.

## Xero and local release verification

The production connector records an existing SGD bank payment against an approved Xero supplier bill through the workspace approval queue. It binds the approval to the organisation, bill, supplier, account, amount, date and bank reference. Before writing it checks the current bill and account again. Success requires a matching Xero payment receipt.

A durable execution key prevents a second approval from recording the same bill, account and bank reference. Successful and uncertain writes reserve that key. A reviewer can release it after confirming the payment was absent. The migration expires earlier Xero proposals, which did not verify bill and account details. Existing Xero accounts need to reconnect to grant the payment scope.

The local integration fixture verified approvals, concurrent approvals, stale terms, matching receipts, missing receipts, lost responses and reconciliation. Separate approval, integration hub, customer-work, migration, production-configuration and distribution tests also passed. No live Xero organisation was contacted. [Xero Payments API](https://developer.xero.com/documentation/api/accounting/payments/)

The previous hosted rehearsal used source ID `f95e40eb61d727796b096f1a`. The local HTTPS rehearsal passed against its prepared standalone bundle. The fixture restored the database and encrypted settings to fresh private directories and returned ready through the proxy in about seven seconds. It also verified unauthenticated access, origin enforcement, concurrent readiness probes and the unavailable response after storage loss. This timing is from a small synthetic restore and does not establish a production recovery time.

The immigration HTTP suite and the core worker browser suite both passed on the same final bundle. They covered private upload and revocation, workspace recovery, account forms, agent runs, customer tasks, invoices and interrupted approvals. Verification used loopback services and fixtures. A deployment-specific build and live provider acceptance remain pending.
