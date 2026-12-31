/**
 * Runs once when the NEXUS server starts. Starts the background jobs, each of which
 * only acts for workspaces that switched it on:
 * - the daily reel scheduler (workspaces with posting slots; NEXUS_REEL_SCHEDULER=off disables it)
 * - the daily "Today" brief (NEXUS_BRIEF_SCHEDULER=off disables it)
 * - the watched NEXUS Brain folder (NEXUS_BRAIN_FOLDER=off disables it)
 * - the Telegram chat inbox, for workspaces that switched it on (NEXUS_TELEGRAM_CHAT=off disables it)
 * It also notes the app start for the opt-in usage steps (nothing is sent without a "yes").
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    if (process.env.NEXT_PHASE === "phase-production-build") return;
    // Never start scheduled delivery until the hosted installation is usable.
    if (process.env.NEXUS_HOSTED === "1") {
      const { hostedBlockers } = await import("./lib/production/config.mjs");
      const issues = hostedBlockers(process.env, process.env.NEXUS_BUILT_CLIENT_CONFIG);
      if (issues.length) throw new Error(issues.join(" "));
      const { db } = await import("./lib/auth/db");
      const { databaseReady } = await import("./lib/auth/readiness");
      if (!await databaseReady(db)) throw new Error("Hosted database is not ready.");
    }
    if (process.env.NEXUS_IMMIGRATION === "on") {
      const { startOutbox } = await import("./lib/nexus/immigration/delivery");
      startOutbox();
    }
    // Keep the synthetic case demo independent of external scheduled services.
    if (process.env.NEXUS_CASE_DEMO === "1") return;
    if (process.env.NEXUS_WA_DRAFTS === "on") {
      const { startInbox } = await import("./lib/nexus/customer-work/inbox");
      startInbox();
    }
    const { startReelScheduler } = await import("./lib/nexus/reels/scheduler");
    startReelScheduler();
    // Released reels from the Owner's nexus-reels folder into the library (NEXUS_REEL_AUTO_IMPORT=off disables it).
    const { startReelAutoImport } = await import("./lib/nexus/reels/auto-import");
    startReelAutoImport();
    const { startBriefScheduler } = await import("./lib/nexus/brief/scheduler");
    startBriefScheduler();
    // Product Finder's daily run: only for workspaces where the Owner set it up (NEXUS_PRODUCT_FINDER_SCHEDULER=off disables it).
    const { featureAvailable } = await import("./lib/nexus/product-profile");
    if (featureAvailable("product-finder")) {
      const { startProductFinderScheduler } = await import("./lib/nexus/product-finder/scheduler");
      startProductFinderScheduler();
    }
    const { startTelegramChatPoller } = await import("./lib/nexus/telegram-chat/chat");
    startTelegramChatPoller();
    const { startBrainFolderWatcher } = await import("./lib/nexus/brain-folder/watcher");
    startBrainFolderWatcher();
    const { recordAppStart } = await import("./lib/nexus/telemetry/client");
    void recordAppStart();
  }
}
