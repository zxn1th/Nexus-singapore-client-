# NEXUS

First milestone: a desktop-first spatial AI workforce operating interface for Karthik, Singapore.

The application opens directly into a private demo neural environment with a genuinely three-dimensional branched intelligence core and three isolated workspace ecosystems. Nexus Business deploys Operations, Sales, Executive Assistant, Finance and Marketing. Personal deploys Personal Finance, Travel Planning and Daily Life. Ventures intentionally starts empty.

The signature workflow routes a command into the core, through agents and authorised sample sources, and back into an approval checkpoint. The checkpoint waits indefinitely for a human decision. Approve resumes execution, edit updates the actual proposal, and reject stops the operation. Results include inspectable, downloadable sample documents and an activity trail. Currency is explicitly S$, with en-SG dates and Asia/Singapore times.

## Run

Install with `npm install`, then run `npm run dev` (port 5173). Validate with `npm run typecheck` and `node scripts/verify-nexus.mjs`. Build with `npm run build`.

## Architecture

- Next.js App Router conventions on the Sites Vinext runtime; strict TypeScript and React 19.
- React Three Fiber and Three.js: seeded open dendritic trees with attached child branches, an asymmetric computational nucleus, shader particles and a subtle field. Role-specific arbors distinguish agents. Bundles contain 8–12 fine strands with directional packet heads and trails; a paused packet resumes at its checkpoint after approval. Foreground and distant arbors establish three depth layers.
- Workspace entry expands compact clusters into agent ecosystems while the camera approaches. Screen-space labels reveal workspace names globally, agents locally and connectors in context. Projected path coordinates position the compact approval surface beside its actual checkpoint. Hover resolves relevant routes; selected agents attach to translucent context planes.
- A quiet header and navigation palette replace section tabs. The small command surface expands on focus, compresses submitted text into a packet and becomes execution status. Reduced motion and quality preferences remain available through the palette or profile.
- Zustand holds navigation, isolated workspace context, decisions and execution state.
- `lib/nexus/types.ts` defines graph and service/event contracts. `seed.ts` contains configurable demo identities and data. `service.ts` is the deterministic simulated event adapter; swap its `WorkforceService` implementation for a server event transport.
- UI is split into custom primitives, navigation, command dock, palette, contextual panels and scene components. There is no visual dependency on the starter's component library.
- Mobile uses a functional reduced network. WebGL failures retain accessible workspace controls. Display preferences support reduced motion and rendering quality.

## Demo boundaries

This milestone is an interactive frontend demonstration. The entry screen creates no authentication session. External sources and execution are simulated and labelled accordingly. No emails are sent, bookings made, funds transferred or live accounts connected. An approved proposal is recorded only in session memory. Only rendering and motion preferences are saved locally. Refresh resets demo activity, proposals and deployments.

Production work still requires server authentication/authorisation, persistent execution/audit records, verified connector adapters and consent, and a real orchestration backend. Neither hidden buttons nor graph boundaries provide backend security. No regulatory or tax assumptions are hardcoded.

## Verification

`scripts/verify-nexus.mjs` checks the service/store integration with a deterministic clock: indefinite approval blocking, continuation, edited proposal data, subsequent result consistency, explicit SGD, rejection, disabled-agent guards and workspace isolation. It also checks finite deterministic procedural geometry, hierarchy and a vertex budget. The production build, TypeScript checks and browser visual checks are separate.
