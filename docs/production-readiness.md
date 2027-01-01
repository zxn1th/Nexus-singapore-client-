# Nexus Workforce production readiness

This checklist covers the hosted Nexus Workforce release and the Singapore KSK pilot. The hosted product and KSK have separate release decisions. Keep KSK on fictional data and the local test inbox until the KSK controls and pilot checks below are signed off. The pilot ends at consultant review.

**Local** means there is relevant local verification. **Partial** means an implementation or test covers part of the check. **Open** means a required change or verification is outstanding. Each check calls for evidence from the release candidate and, where relevant, its target environment.

## Build, release and configuration

These checks cover how the approved code becomes a repeatable, isolated deployment. [Next.js production checklist](https://nextjs.org/docs/app/guides/production-checklist) · [Next.js self-hosting](https://nextjs.org/docs/app/guides/self-hosting) · [NIST Secure Software Development Framework](https://csrc.nist.gov/pubs/sp/800/218/final)

| # | Check | Nexus status and evidence to close |
| --- | --- | --- |
| 1 | Define the release profile and enabled features | **Partial.** Product profiles and the immigration feature flag exist. Record the approved profile, origin, feature flags, operator and rollback owner for this deployment. |
| 2 | Reproduce the production build | **Partial.** The core standalone build and packaging passed locally. Build from a clean release checkout, record the commit and artifact checksums, and deploy the same artifact tested in staging. |
| 3 | Enforce CI quality gates | **Partial.** CI defines type, lint, profile, security and pilot checks. Require the applicable checks before merging and record their results for the release candidate. |
| 4 | Scan dependencies and review changes | **Local.** Root and desktop npm audits reported zero advisories during this review. Keep the audits in CI and document dependency or vulnerability exceptions with owners and expiry dates. |
| 5 | Separate development, staging and production | **Local.** Hosted configuration checks cover product storage and build identity. Confirm separate identity projects, credentials, data paths, origins and provider grants on the target. |
| 6 | Validate startup configuration and health probes | **Local.** Hosted configuration and immigration preflight tests passed. Run the applicable preflight on the staged release and verify the liveness and readiness probes before routing traffic. |
| 7 | Control rollout and rollback | **Partial.** The hosted runbook documents rollback. Rehearse stopping writers, migrating, promoting the tested release, and restoring the matching database, files and keys. |

## Access, files and privacy

Verify these controls at both the application and hosting layers, using accounts and data created for testing. [OWASP ASVS](https://owasp.org/www-project-application-security-verification-standard/) · [OWASP File Upload guidance](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html) · [Singapore PDPC ICT data protection guide](https://www.pdpc.gov.sg/-/media/Files/PDPC/PDF-Files/Other-Guides/Tech-Omnibus/Guide-to-Data-Protection-Practices-for-ICT-Systems.pdf?la=en)

| # | Check | Nexus status and evidence to close |
| --- | --- | --- |
| 8 | Secure staff identity and account lifecycle | **Local.** Session expiry, sign-out and password-change checks exist. Verify hosted identity, privileged-account MFA policy, recovery and offboarding with staging identities. |
| 9 | Enforce tenant and case permissions | **Local.** Case assignments and workspace access checks exist. Verify the full owner, preparer, reviewer, applicant and unrelated-user matrix after reassignment and revocation. |
| 10 | Scope upload invitations and browser sessions | **Local.** Intake uses scoped, expiring and revocable grants. Verify expiry, revocation and isolation behind the target proxy. Define how a client can upload throughout the two-day period when current links expire in one hour. |
| 11 | Protect requests at the web edge | **Partial.** Nexus checks origins on case writes and applies response headers and rate limits. Confirm TLS, Host and Origin forwarding, request and time limits, and private cache behavior on the deployed origin. |
| 12 | Validate and scan uploads | **Local.** The synthetic tests cover file types, sizes, unreadable inputs and scanner failure. Verify the production scanner and its signatures, resource limits, and the failure and recovery paths on the target host. |
| 13 | Protect documents and secrets at rest | **Partial.** Originals use private storage and hosted preflight checks storage and secret configuration. Verify volume and backup encryption, file permissions, key access and key rotation. |
| 14 | Govern personal data throughout its lifecycle | **Open.** Approve the data inventory, purpose, client notice, retention and deletion workflow. Verify disposal of originals, review exports and provider copies and how backup retention affects removal. |

## KSK workflow and AI oversight

Priya validates the first two to three pilot cases and holds final consultant approval. Use fictional cases to prove each new workflow step before it can process real applicant data. [NIST Generative AI Profile](https://www.nist.gov/publications/artificial-intelligence-risk-management-framework-generative-artificial-intelligence) · [OWASP AI Agent Security guidance](https://cheatsheetseries.owasp.org/cheatsheets/AI_Agent_Security_Cheat_Sheet.html)

| # | Check | Nexus status and evidence to close |
| --- | --- | --- |
| 15 | Approve the questionnaire and requirements source | **Open.** Supply the KSK questionnaire and Priya-approved document rules, applicability, source and effective version. The current checklist is illustrative. |
| 16 | Start collection on case creation and assignment | **Local.** Case creation and consultant assignment enqueue the work in one transaction. The worker prepares one scoped request draft. Validate the client-approved template and retry behavior in the next staging rehearsal. |
| 17 | Extract evidence and resolve uncertainty | **Partial.** The KSK form prefills supported fields with page citations and flags conflicts. Local OCR has a synthetic PNG and scanned PDF test. Verify the approved mappings on representative documents and review uncertain values with the consultant. |
| 18 | Collect missing answers and client declarations | **Local.** The fictional KSK form requests unsupported answers and an explicit declaration on the current evidence. Validate the exact approved questionnaire and declaration wording before any live use. |
| 19 | Restrict AI data access and actions | **Partial.** Immigration extraction is bounded and the optional model is local. Validate which data and tools the KSK worker may use, treat uploaded content as untrusted input, and enforce permissions and approval in application code. |
| 20 | Deliver reminders and stop when received | **Local.** Each KSK draft requires the assigned consultant’s approval. The test inbox receipt starts the 48-hour check. Stale follow-up drafts refresh or cancel when files arrive. Approve the production channel, consent and message policy separately. |
| 21 | Prepare the review pack and record final approval | **Local.** KSK prepares a cited draft automatically. All cases require assigned-reviewer approval for the current revision before export or download. Confirm the approval handoff and review the first two to three cases before live use. |

## Reliability, recovery and integrations

Use disposable data and sandbox accounts when testing interruption, recovery and provider failure. [Google SRE launch checklist](https://sre.google/sre-book/launch-checklist/) · [SQLite guidance on network filesystems](https://www.sqlite.org/useovernet.html)

| # | Check | Nexus status and evidence to close |
| --- | --- | --- |
| 22 | Prove durable storage and writer capacity | **Partial.** The documented topology uses one writer and a persistent local volume. Measure lock contention, file capacity and disk-full behavior under representative concurrent uploads and worker jobs. |
| 23 | Rehearse migrations with existing data | **Partial.** The migration and readiness tooling exist. Rehearse on a representative copy and confirm that original files, provenance, permissions and prior case records still resolve. |
| 24 | Restore backups and measure recovery | **Open.** The restore procedure is documented. Restore a checkpointed database, the corresponding files and keys into isolation, and record actual recovery time and data loss against agreed targets. |
| 25 | Handle interrupted and repeated work safely | **Local.** Synthetic tests cover upload replay, worker recovery and uncertain delivery. Exercise restarts or shutdowns mid-upload and mid-job on staging and confirm no duplicate sends or lost originals. |
| 26 | Verify external providers and webhooks | **Partial.** Mocked WhatsApp tests cover callback and receipt handling. In a separately authorized sandbox, verify account and template binding, token expiry, provider limits, callback handling and reconciliation. Keep real client delivery disabled for the KSK rehearsal. |
| 27 | Test the release artifact through the browser | **Local.** The standalone core browser suite passed the legacy case journey and the synthetic KSK journey from initial inbox request to approval. Repeat against the exact staged artifact. |
| 28 | Measure capacity and failure behavior | **Open.** Set expected case, upload and export volumes. Measure error rates, response latency and job delay, then test degraded storage, scanner and provider states against those targets. |

## User experience and operations

Measure the journeys users and operators rely on, including service degradation and escalation. [WCAG 2.2](https://www.w3.org/TR/WCAG22/) · [Web Vitals](https://web.dev/articles/vitals) · [Google SRE launch checklist](https://sre.google/sre-book/launch-checklist/)

| # | Check | Nexus status and evidence to close |
| --- | --- | --- |
| 29 | Verify accessibility | **Partial.** Browser checks cover selected keyboard flows and narrow layouts. Check the full applicant and reviewer flows against WCAG 2.2 AA, including focus, labels, contrast, error recovery and screen-reader announcements. |
| 30 | Verify browser, device and locale support | **Partial.** The synthetic suite uses Chrome at mobile and desktop widths. Test supported browsers and devices with real file pickers, and confirm Singapore time and date behavior at deadline boundaries. |
| 31 | Verify user-facing errors and retry paths | **Partial.** The portal reports upload and link errors. Verify expired links, upload interruption, an unavailable server, missing permissions and actionable recovery messages on the built release. |
| 32 | Set user-facing performance budgets | **Open.** Measure representative pages on mobile and desktop and set budgets for page load, responsiveness and layout shifts. Measure upload and export completion separately. |
| 33 | Monitor and alert without leaking case data | **Partial.** Health probes and case History exist. Add or verify telemetry for failed uploads, scanner health, outbox lag and uncertain delivery. Confirm that logs and alerts omit invitation tokens, document text and client contact details. |
| 34 | Rehearse incident response and the kill switch | **Partial.** Workspace disablement and operational instructions exist. Name responders and rehearse isolating intake and delivery, invalidating grants, preserving evidence and assessing notification obligations. |
| 35 | Record release acceptance | **Open.** Require release evidence for the selected hosted profile. For KSK, obtain Priya’s validation of two to three pilot cases, document acceptance of the full case flow and keep final approval with Priya. |

## Local verification

Run `npm run typecheck`, `npm run lint`, `npm run test:security`, `npm run test:workspace-boundaries`, and `npm run test:production` from the release checkout. With Chrome installed, `npm run test:pilot` builds and tests the standalone core release with disposable data. Stop any development server in the checkout before the build. Run the applicable preflight and restore checks separately on the target environment.

The [CI workflow](../.github/workflows/quality.yml), [hosted setup guide](hosted-setup.md), and [immigration pilot runbook](immigration-pilot/RUNBOOK.md) cover the other release profiles and operating procedures.
