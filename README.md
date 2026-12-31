# Nexus Workforce Desktop 0.1.38

Nexus uses Next.js App Router, Node, React and Prisma with SQLite. Electron runs the standalone Next server on loopback. The active schema is `prisma/schema.prisma`. The D1 and Drizzle examples are separate from the product database.

## Customer work and hosted setup

See the [customer work and deployment guide](docs/hosted-setup.md) for the 20 tasks, WhatsApp intake, AI and connector tests, product separation and hosted preflight.

## Open the Mac evaluation

Double-click **Nexus Singapore Demo.app** on the prepared Intel Mac. The app starts its own local server and opens the sample consultancy. Select **How to try a sample case**. See the [client handover](docs/immigration-pilot/CLIENT-HANDOVER.md) for data locations and release limitations. This synthetic app is separate from the standard licensed desktop product.

To reproduce the evaluation, first complete the optimized build and `desktop:prepare` below, then run `npm run desktop:demo:mac` and `npm run test:desktop-demo`. The test uses a fresh temporary profile. Only package an app built for the same architecture as the included Prisma engine. The native demo always uses the local fixture scanner, one-click test sign-in and local test inbox.

## Run the synthetic immigration demo

Use Node.js 24.15+ on the 24.x line and npm 11 or newer in this directory. Start with a fresh development checkout, without a production environment file.

```sh
npm run install:ci
npm run db:generate
npm run demo
```

Open the printed loopback URL, usually [the demo on port 3000](http://127.0.0.1:3000/demo), and select **Sign in to synthetic demo**. A busy port can be changed with `NEXUS_DEMO_PORT`. The launcher provisions separate fictional users and workspaces, a private local database, fixture scanning and a local test inbox. The demo needs no external account. Use fictional documents only. The link is usable on this device. Do not expose the demo server or share its keys.

Follow the [Singapore PR walkthrough and operations guide](docs/immigration-pilot/RUNBOOK.md).

Stop the server with Ctrl+C. Running `npm run demo` again preserves the demo under `~/.nexus-workforce-synthetic-v1`. To intentionally discard **only the synthetic case history, files, keys and fixture accounts**, stop it and run `npm run demo:reset`. Keep this directory outside version control and release bundles.

See [the pilot documentation](docs/immigration-pilot/) for the sample case, test evidence and live-pilot limitations.

## Client evaluation

Read the [client handover](docs/immigration-pilot/CLIENT-HANDOVER.md). For an evaluation using the optimized server, install the two locked dependency trees on the target machine. Keep all provider credentials out of the evaluation environment.

```sh
npm run install:ci
npm ci --prefix desktop
npm run db:generate
npm run build
npm run desktop:prepare
npm run demo:built
```

This serves the synthetic demo locally. Reuse `npm run demo:built` after stopping the server. Rebuild after code changes. Use `npm run test:pilot` for the isolated regression suite with Chrome installed. A compatible local Chromium executable may be specified in `NEXUS_BROWSER_PATH`. The source archive contains no usable accounts, installer, database or installed dependencies.

## Develop the general web application

After installing dependencies and generating the Prisma client, use a separate checkout and disposable database for development.

```sh
npm run setup
npm run dev -- --hostname 127.0.0.1
```

This serves [the web application](http://127.0.0.1:3000). Setup initializes missing local keys in `.env` and runs the supported migration path. It leaves provider configuration and existing secrets intact. It creates no default login, subscription or administrator. To regenerate Prisma after schema changes use `npm run db:generate`.

- For local test accounts, enable both loopback emulator variables in `.env` and run `npm run auth:emulator` in another terminal before starting Next. Set both project IDs to `demo-nexus-auth`. Create synthetic accounts through sign-up. Production refuses emulator settings.
- For hosted Firebase, use the same explicitly configured project on client and server, service-account credentials from an authorized secret store, verified email and a persistent SQLite database. Configure client settings before the build. Set server secrets at runtime. Never commit or package the service account.
- `GET /api/health` reports the basic database ping. `GET /api/ready` additionally requires the local session key, the installed migration set and usable login columns and index. A 503 response blocks launch. Use the readiness endpoint for startup checks.
- Keep `NEXUS_CASE_DEMO` disabled outside the standalone synthetic launcher. The server-side immigration setting and workspace permission checks are separate from the product profile.

## Existing installations and upgrades

1. Stop all writers, including background workers. Make a private, consistent backup of the database and any SQLite journals, the matching private file directory and the original secret configuration. On desktop preserve the entire Electron userData directory and keychain access. Verify a restore on an isolated copy before changing the installation.
2. Have the administrator verify existing ownership against immutable IDs. Existing database administrator flags remain. If a hosted operator previously relied solely on an email or name, configure the verified Firebase UID as `NEXUS_ADMIN_UID` before rollout and confirm access with the legitimate account. For owner-only Product Finder and reel automation, configure comma-separated, case-sensitive database User IDs in `NEXUS_OWNER_IDS` for approved administrators. Username and mailbox matches confer no permissions. Preserve provisioned accounts. Resolve UID conflicts through a verified migration, never by silently relinking email.
3. Set `DATABASE_URL` explicitly to the intended persistent SQLite file. Relative paths such as `file:./nexus.db` resolve under `prisma/`. Use an absolute path for a hosted instance. Run `npm run db:generate` then `npm run db:migrate`. The latter creates missing directories and files, applies the SQL history and reconciles legacy login columns and the username index. Desktop runs the same reconciliation after its packaged migrations. A raw Prisma deploy alone omits the historical repair. Keep old migration files unchanged.
4. Stop on duplicate usernames, failed migrations, missing history or incorrect secrets. Check SQLite integrity and foreign keys on the backup. Reconcile conflicting accounts with explicit authorization. For rollback, stop all processes, restore the matching database, file tree, keys and previous application together. Never point an older binary at a partially upgraded database. Check readiness, sign-in and workspace access, then re-enable workers.
5. For a hosted upgrade, follow the [standalone build and startup instructions](docs/hosted-setup.md#hosted-setup). Use `npm run preflight:hosted` and `npm run start:hosted`. The local `npm run start` command skips the hosted checks. Use a single writer with a persistent volume and restricted access. Never share a SQLite file over a network filesystem between desktop installations. The packaged desktop server must stay loopback-only.

Use `npm run setup` for fresh development and `npm run db:migrate` for upgrades. Keep the same credential encryption key across restarts. If an old installation used a fallback key, pin its original value in the secret store before rotating any session key. Rotating data-encryption keys requires a separate tested re-encryption and recovery procedure.

### Billing recovery

Stripe subscription, invoice, audit and event writes commit together. Retry the same verified event after resolving a database failure. A replay can claim pending notifications after a crash. For a stale `DISPATCHING` or `REVIEW_REQUIRED` event, check the provider records and invoice before any manual reconciliation. The application will not automatically replay an ambiguous external send. Notification configuration and provider acceptance are separate from payment state.

## Verification

```sh
npm run test:bootstrap
npm run test:workspaces
npm run test:security
npm run test:reserved-identity
npm run test:stripe-events
npm run test:immigration
npm run test:immigration-browser
# All pilot checks against a newly built standalone server, with Chrome installed
npm run test:pilot
npm run typecheck
npm run lint
npm run build
```

Run `npm run test:auth` with the isolated Firebase Auth emulator listening on loopback port 9099 and port 5174 free. Avoid parallel Next builds and dev servers in one checkout. Some test suites require their corresponding product profile. Keep the real connector and live-agent tests separate from synthetic acceptance.

For Electron, install its additional dependencies with `npm ci --prefix desktop`. Follow [desktop build and smoke-test instructions](desktop/README.md). Use the platform-specific package script, then test the matching binary with `npm run desktop:smoke`. Separately check a normal authorized first run, sign-in and relaunch. A smoke test alone cannot establish a licensed production install.
