export function parseAllowedToolKeys(value: string | null): string[] {
  if (!value) return [];
  try {
    const keys: unknown = JSON.parse(value);
    return Array.isArray(keys) && keys.every((key) => typeof key === "string") ? keys : [];
  } catch {
    return [];
  }
}
