export function errorString(error: unknown, field: "code" | "name"): string | undefined {
  if (typeof error !== "object" || error === null || !(field in error)) return undefined;
  const value: unknown = Reflect.get(error, field);
  return typeof value === "string" ? value : undefined;
}

export function errorNumber(error: unknown, field: "status" | "statusCode" | "retryAfterMs"): number | undefined {
  if (typeof error !== "object" || error === null || !(field in error)) return undefined;
  const value: unknown = Reflect.get(error, field);
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}
