export function startPageRequest(load: (signal: AbortSignal) => void) {
  const controller = new AbortController();
  // Avoid dispatching the request during a mount that immediately cleans up.
  queueMicrotask(() => {
    if (!controller.signal.aborted) load(controller.signal);
  });
  return () => controller.abort();
}
