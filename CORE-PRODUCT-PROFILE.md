# Nexus core product profile (local prototype)

The downloadable product is **core by default**. Existing industry code and data models are retained but the core experience omits the trade packs, Site Safety, Real Estate Automator and Product Finder. Generic chat, agents, files (Second Brain), Today, workflows/Business Systems, app connections, approvals and settings remain.

The workspace neural circles and accessible/mobile buttons give direct access to everyday tools; specialty links, routes, pack rules, specialty agents, specialist connectors, industry brief sections and Product Finder startup are gated. Existing records are not deleted.

Set `NEXT_PUBLIC_NEXUS_PRODUCT_PROFILE` before the Next.js build and use the same value when running. Values:
- `core` (unset/default): clean public download.
- `legacy`: previous all-industry build for migration/testing.
- `property`, `site-safety`, `commerce`: one specialist surface with common Nexus tools.
- `interior-design`, `renovation`, `car-workshop`, `car-dealer`, `insurance`, `barber`: common tools plus the designated trade pack.

These profiles are **not** separate released applications, user entitlements, security/data isolation, or a customer integration marketplace. They are an initial local reversible product boundary. A future opt-in installation flow needs authenticated grants, separate per-tenant data/access boundaries, migration/rollback, tests and an explicit approved release. Never share a production database across independent client installations by default.

Proof: `node --import tsx scripts/verify-product-profile.mjs` under core, plus standard test suites; use `legacy` when running tests aimed at the full prior product. No deployment or paid provider access is required.
Core follow-up: construction connectors are excluded from the gateway and catalogue unless a site-safety/legacy profile allows them. Files & Storage remains available for generic Google Drive; the brand-specific TikTok connector belongs to commerce/legacy. Core displays a smaller Essentials agent group with access to the full generic catalogue on request; underlying deployments and permissions are unchanged.
