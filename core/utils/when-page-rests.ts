const IDLE_TIMEOUT_MS = 2_000;

export const IDLE_FALLBACK_MS = 200;

function whenIdle(callback: () => void): () => void {
  if (typeof window.requestIdleCallback === "function") {
    const handle = window.requestIdleCallback(callback, { timeout: IDLE_TIMEOUT_MS });
    return () => window.cancelIdleCallback(handle);
  }

  const handle = window.setTimeout(callback, IDLE_FALLBACK_MS);
  return () => window.clearTimeout(handle);
}

export function whenPageRests(callback: () => void): () => void {
  let cancelIdle: (() => void) | undefined;

  function waitForIdle() {
    cancelIdle = whenIdle(callback);
  }

  if (document.readyState === "complete") waitForIdle();
  else window.addEventListener("load", waitForIdle, { once: true });

  return () => {
    window.removeEventListener("load", waitForIdle);
    cancelIdle?.();
  };
}
