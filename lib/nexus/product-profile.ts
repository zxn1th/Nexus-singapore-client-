/** Build-time product surface. This is not an authorization or data-isolation mechanism. */
const PACK_BY_PROFILE: Record<string, string> = {
  "interior-design": "interior_design", renovation: "renovation_contractor",
  property: "property_agent", "car-workshop": "car_workshop",
  "car-dealer": "car_dealer", insurance: "insurance_agent", barber: "barber",
};
export type ProductFeature = "packs" | "real-estate" | "product-finder" | "safety";
export function productProfile(value = process.env.NEXT_PUBLIC_NEXUS_PRODUCT_PROFILE): string {
  return value && (["core", "legacy", "commerce", "site-safety"].includes(value) || Object.hasOwn(PACK_BY_PROFILE, value)) ? value : "core";
}
export function featureAvailable(feature: ProductFeature, profile = productProfile()): boolean {
  if (profile === "legacy") return true;
  switch (feature) {
    case "packs": return Object.hasOwn(PACK_BY_PROFILE, profile) || profile === "site-safety";
    case "real-estate": return profile === "property";
    case "product-finder": return profile === "commerce";
    case "safety": return profile === "site-safety";
  }
}
export function packAvailable(key: string, profile = productProfile()): boolean {
  return profile === "legacy" || (Object.hasOwn(PACK_BY_PROFILE, profile) && PACK_BY_PROFILE[profile] === key);
}
export function agentAvailable(key: string, profile = productProfile()): boolean {
  if (key === "wsh_coordinator") return featureAvailable("safety", profile);
  if (key === "property_agent_assistant") return featureAvailable("real-estate", profile);
  return true;
}
const CONSTRUCTION_CONNECTORS = new Set(["autodesk", "sharepoint_project", "procore", "site_safety"]);
export function connectorAvailable(key: string, profile = productProfile()): boolean {
  if (CONSTRUCTION_CONNECTORS.has(key)) return featureAvailable("safety", profile);
  if (key === "real_estate_automator") return featureAvailable("real-estate", profile);
  // The current TikTok implementation is specific to the separate commerce brand.
  if (key === "tiktok") return featureAvailable("product-finder", profile);
  return true;
}
/** UI grouping only: no change to deployment, entitlements or routing. */
const ESSENTIAL_AGENTS = new Set(["general", "executive_assistant", "operations", "sales", "finance", "marketing", "research", "communication", "files", "automation", "nexus_help", "daily_life"]);
export function isCoreEssentialAgent(key: string): boolean {
  return ESSENTIAL_AGENTS.has(key);
}
export function blockedProductRoute(path: string, profile = productProfile()): boolean {
  const match = path.match(/^\/(?:app\/w|api\/workspaces)\/[^/]+\/(packs|real-estate|product-finder|safety)(?:\/|$)/);
  const feature = match?.[1] ?? (/^\/api\/product-finder(?:\/|$)/.test(path) ? "product-finder" : undefined);
  return !!feature && !featureAvailable(feature as ProductFeature, profile);
}