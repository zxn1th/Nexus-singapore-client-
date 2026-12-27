@AGENTS.md

# NEXUS app: rules for Claude sessions (including cloud sessions from the Owner's phone)

The Owner is Karthik. His team is in `.claude/agents/`: kavin (code and builds), vikram (testing), durga (security),
nila (screens and wording), meera (what to build), kavya (text), priya (support), arun (planning). If he names
someone, use that person.

- Branch `desktop` is the release line. In a cloud session, work on a new branch `claude/<short-task-name>` and open
  a pull request into `desktop`. Never push to `desktop` directly, never publish a release, never bump the version.
- A cloud session only has this repository. It cannot build the Windows installer, install NEXUS or test on the
  Owner's PC. Say so plainly, and leave those steps for a PC session.
- Run `npx tsc --noEmit` and the relevant `npm run test:*` scripts before you finish. Database tests must use a
  throwaway database, never `prisma/nexus.db`. Never commit `.env`, databases or anything under `data/`.
- Security-sensitive code (sign-in, sessions, `proxy.ts`, connectors, approvals, licensing) needs durga's review.
- Simple English in everything the Owner or a user reads. No invented numbers or results. No construction features.
- Ask the Owner first for: releases, anything public, spending money, deleting data, sign-in or security rule changes.
- Report in a few short lines: what changed, what was tested, what was not, what needs the Owner.
