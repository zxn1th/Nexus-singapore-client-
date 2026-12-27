/**
 * Converts a workspace display name into a clean, URL-safe slug.
 * Handles Pte. Ltd., special characters, and trims dashes.
 */
export function generateSlug(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/pte\.?\s*ltd\.?/gi, "")
    .replace(/holdings/gi, "holdings")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  return base || "workspace";
}
