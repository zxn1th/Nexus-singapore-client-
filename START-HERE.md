# Nexus Workforce Desktop

For the Singapore workflow, start with the [client evaluation guide](docs/immigration-pilot/CLIENT-HANDOVER.md).

For development, start with [the setup and upgrade guide](README.md). It covers a clean install, isolated synthetic demo, verification and rollback. For Electron, see [desktop packaging](desktop/README.md).

- Web routes and views live in `app/` and `components/`.
- Server services and authorization live in `lib/`.
- `prisma/schema.prisma` and `prisma/migrations/` define the active SQLite database.
- `desktop/` contains the Electron main process, preload, startup and packaging code.
- `scripts/` contains the bootstrap and verification commands.

Use synthetic records only for development. Keep credentials and personal files outside the project. Read `AGENTS.md` before editing Next.js code.
