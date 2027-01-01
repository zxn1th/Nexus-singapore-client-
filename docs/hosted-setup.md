# Customer work and hosted setup

## Run a customer journey

1. In a business workspace, sign in as the owner or an administrator. In AI Workforce, deploy General or the relevant helper. In AI Setup connect a text model. Select a connected account in Integrations only when it is needed.
2. Open **Customer work**. Create a WhatsApp Booking Agent task for a fictional buyer. Enter an international number or email, a due date, and the actual available times. Verify that Today shows the due task.
3. Choose the context before preparing a draft. For an email contact, Gmail searches for that sender. Inbox Sorter can also sample the inbox without a customer email. Drive searches filenames by customer or project. Calendar reads upcoming time slots. The optional Second Brain selection searches document excerpts. Never treat those samples as a complete calendar or mailbox.
4. Review and edit the result. Select the destination account. A Gmail draft, Gmail send, WhatsApp text reply or 30-minute Calendar hold creates one approval. The hold copies the reviewed text into the calendar without inviting the customer. Confirm that the calendar is appropriate for those notes.
5. Inspect the exact details in **Approvals**. Use Reject during an offline walkthrough. A provider acceptance does not establish customer receipt. For an uncertain result, inspect the connected account and record the actual outcome in Approvals before proceeding.
6. Refresh Customer work, record the outcome, and search for it in **Decisions**. Assign Follow-Up Writer to the same contact. When worker memory is enabled, the latest eight matching records can supply context. Open tasks remain visible until closed. Create a new task for a second delivery.
7. Try Finance Chief with opening cash and weekly costs. Check the 13 weekly rows against local unpaid invoices. The calculation uses SGD, omits overdue invoices and assumes collection on each due date.

## What the workers can use

| Worker tasks | Actual inputs and limits |
| --- | --- |
| WhatsApp Receptionist, WhatsApp Booking Agent, WhatsApp Lead Qualifier, WhatsApp Reminder Agent, Follow-Up Writer, Review Responder | Draft text from enquiries, supplied facts and selected context. A person chooses the recipient and approves sending. No automatic booking confirmation, public review posting or unrestricted outreach. |
| Chief of Staff, Lead Researcher, Deal Coach, Customer Listener | Rank open work or analyze supplied leads, commitments and feedback. No prospect database or background collection of private conversations. |
| Content Studio, Meeting Note Taker, Proposal Writer, Contract Reader | Work from supplied transcripts, notes and clauses. Content Studio checks for seven numbered posts. No microphone recording, transcription, signature or legal determination. |
| Finance Chief, Subscription Auditor, Competitor Watcher | Local invoice projection or analysis of supplied usage and dated prices. No bank connection, automatic cancellation or continuous competitor feed. |
| Inbox Sorter, Weekly Planner, Life Planner | Rank available mail samples or suggest time blocks using selected events. No mailbox modification. |

Existing workers can run 19 tasks with the configured model. Finance Chief calculates the projection locally. The application records requests, drafts, evidence summaries, due dates and decisions in SQLite. Owners and admins share access. There is no automatic retention deadline for these records. Plan export, retention and deletion before storing personal information. Matching uses the normalized contact or, if blank, the project name with no contact. Avoid reusing a blank-contact name for unrelated projects. Chief of Staff can include up to eight open workspace requests. Text excerpts are sent to the configured provider, and generated work can contain mistakes.

## Separate installations

Choose a profile at build time. Keep a separate release, service account, HTTPS origin, identity project, secrets, database directory, data directory and connector grants for each product. A profile flag changes the visible tools and assistant context. It cannot isolate shared credentials. Hosted startup checks storage markers. They prevent accidental reuse of a bound directory. They cannot attest to the contents of an unmarked database. Never bind unknown or shared data.

| Build profile | Business surface |
| --- | --- |
| core | Nexus Workforce and shared tasks |
| property | Nexus Property, viewing coordinator and property pack |
| site-safety | Nexus Site Safety, corrective actions and safety tools |
| commerce | Nexus Commerce, order support and entitlement-gated Product Finder |
| interior-design, renovation | Nexus Interiors and Nexus Renovation with their respective industry packs |
| car-workshop, car-dealer | Nexus Workshop and Nexus Motors with distinct service and sales packs |
| insurance, barber | Nexus Insurance and Nexus Barber with their corresponding packs |

Existing entitlement and pack activation requirements still apply. The legacy all-features profile is for regression testing. Build and test each specialist release separately. Each build embeds its own product profile.

## Hosted setup

Use Node 24.15+ on the 24.x line with npm 11+ and install both dependency trees from their lockfiles. Run a single application process on a persistent volume. Serve the loopback listener through a reverse proxy with HTTPS, the intended host, body limits and rate limits. Inject settings into the service environment. The examples in .env.example are development defaults. Keep administrator secrets outside the release and never use public variables for them.

1. Set NEXT_PUBLIC_NEXUS_PRODUCT_PROFILE explicitly. Build with the desired public Firebase web app configuration and NEXT_PUBLIC_APP_URL. Use that same public configuration for startup. Set APP_ORIGIN and APP_URL to the same bare HTTPS origin.
2. Supply matching FIREBASE_PROJECT_ID and a private FIREBASE_SERVICE_ACCOUNT_PATH or the client email and private key pair. Disable emulators, synthetic modes, execution lab and immigration for hosted use. Supply distinct random SESSION_SECRET and NEXUS_CREDENTIAL_ENCRYPTION_KEY values. Preserve them across releases.
3. Use an absolute file URL such as file:/srv/nexus/core/db/workspace.sqlite for DATABASE_URL and a separate private NEXUS_DATA_DIR. On Unix use directory mode 0700 and file mode 0600. Include these directories and the encryption key in protected backups. Stop writers before migration. Test restoring a copy before changing an existing installation. Move any legacy credential and document stores during a controlled migration.
4. Run the following from the release root. Bind only after verifying that both directories belong to this product. The binding command writes a product marker and refuses to change an existing one.

```sh
npm ci
npm ci --prefix desktop
npm run build
npm run desktop:prepare
npm run db:migrate
npm run bind:product
npm run preflight:hosted
npm run start:hosted
```

The preparation step also assembles the hosted standalone bundle. Preflight checks the source and build identifiers, public settings, missing or truncated bundle files, private storage, migrations, foreign keys and database integrity. It makes no live identity, model, billing or connector requests. Use /api/ready for the readiness probe. Restore the previous database, files and release together on rollback. Starting an older release on a newer schema is intentionally blocked.

## Provider activation

- Configure GOOGLE_CONNECTOR_CLIENT_ID and GOOGLE_CONNECTOR_CLIENT_SECRET. Register the HTTPS origin with callback paths /api/connectors/oauth/callback/google_gmail, /api/connectors/oauth/callback/google_drive and /api/connectors/oauth/callback/google_calendar. Connect each account through Integrations. Test with a dedicated inbox, file and calendar. Confirm permissions, token refresh, disconnect and revoked access.
- For WhatsApp Business, connect the phone number ID and access token in Integrations. For optional inbound text, configure NEXUS_WA_WORKSPACE, NEXUS_WA_ACCOUNT (business account ID), NEXUS_WA_PHONE (phone number ID), NEXUS_WA_SECRET (app secret) and a separate random NEXUS_WA_VERIFY value of at least 32 characters. Configure the HTTPS /api/customer-inbox callback. Redact callback query strings in proxy logs. The inbox accepts signed text messages for one configured business number and workspace. Non-text content and credential-like messages are skipped. Keep the provider inbox available to handle those cases.
- NEXUS_WA_DRAFTS defaults off. Setting it to on permits background model calls for fresh WhatsApp text, using the workspace owner's AI configuration. Each minute the server checks up to three untouched tasks created in the past day. An interrupted attempt leaves the task for manual preparation. This can incur provider fees. Keep delivery behind approval and check the service window or approved template requirement in the connected account.
- Enable a daily brief to surface overdue tasks and uncertain provider outcomes on schedule. Customer task counts can appear in a forwarded brief. Customer names and message bodies are excluded from the new brief entries.
- For Xero bill payments, reconnect the organisation to grant the payment scope. Ask Finance to record an already-made SGD payment with the Xero bill ID, SGD bank account ID, amount, date and bank reference. Compare the approval with the bank record before approving. The connector records the payment against the bill in Xero. It cannot move funds. If the outcome requires review, look up the payment in Xero and reconcile the approval before starting another request. Verify the workflow with an authorised Xero demo organisation before enabling it for customers. [Xero Payments API](https://developer.xero.com/documentation/api/accounting/payments/) · [Xero OAuth scopes](https://developer.xero.com/documentation/guides/oauth2/scopes/)
- Leave Stripe unset for manual subscriptions. Use `NEXUS_HOSTED_STRIPE_MODE=test` with sandbox keys, a sandbox price and its webhook signing secret on isolated staging data. The default `live` mode requires live keys when Stripe is configured. Verify webhook delivery and run a reconciliation drill before enabling live billing. [Stripe API keys](https://docs.stripe.com/keys)

## Verification

Run `npm run test:production` for configuration and storage checks, npm run test:customer-work for the complete simulated account workflow, and npm run test:worker-browser for the packaged browser walkthrough. npm run test:pilot builds a fresh core bundle and includes the independent synthetic applicant and staff workflows. The browser tests use disposable users. After building and preparing with the synthetic public settings in the quality workflow, run `node scripts/verify-hosted-start.mjs` with the same product profile. This rehearsal uses a temporary HTTPS proxy and confirms readiness after restoring a checkpointed database and encrypted settings. It requires an OpenSSL executable. The test prints local recovery time. Network fixtures test response handling and orchestration. They cannot grade the writing or factual accuracy of a live model.

With a specialist profile selected, run the following with Chrome installed. Use the same profile for the build and tests. The browser test uses a temporary database and a simulated AI provider.

```sh
export NEXT_PUBLIC_NEXUS_PRODUCT_PROFILE=property
npm run build
npm run desktop:prepare
npm run test:customer-work
npm run test:worker-browser -- wizard customerWork specialist
```
