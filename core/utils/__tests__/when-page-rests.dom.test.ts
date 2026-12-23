import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { IDLE_FALLBACK_MS, whenPageRests } from "../when-page-rests";

let readyState: DocumentReadyState;

function provideIdleCallback() {
  const waiting = new Map<number, () => void>();
  Object.defineProperty(window, "requestIdleCallback", {
    configurable: true,
    value: (callback: () => void) => {
      waiting.set(waiting.size + 1, callback);
      return waiting.size;
    },
  });
  Object.defineProperty(window, "cancelIdleCallback", {
    configurable: true,
    value: (handle: number) => waiting.delete(handle),
  });
  return { becomeIdle: () => waiting.forEach((callback) => callback()) };
}

beforeEach(() => {
  vi.useFakeTimers();
  readyState = "complete";
  Object.defineProperty(document, "readyState", { configurable: true, get: () => readyState });
  Object.defineProperty(window, "requestIdleCallback", { configurable: true, value: undefined });
});

afterEach(() => {
  Reflect.deleteProperty(document, "readyState");
  Reflect.deleteProperty(window, "requestIdleCallback");
  Reflect.deleteProperty(window, "cancelIdleCallback");
  vi.useRealTimers();
});

describe("whenPageRests", () => {
  it("waits until the browser is idle", () => {
    const idle = provideIdleCallback();
    const callback = vi.fn();
    whenPageRests(callback);
    expect(callback).not.toHaveBeenCalled();

    idle.becomeIdle();

    expect(callback).toHaveBeenCalledOnce();
  });

  it("waits a moment in a browser that does not tell when it is idle", () => {
    const callback = vi.fn();
    whenPageRests(callback);

    vi.advanceTimersByTime(IDLE_FALLBACK_MS - 1);
    expect(callback).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);

    expect(callback).toHaveBeenCalledOnce();
  });

  it("waits for a page that is still loading", () => {
    readyState = "interactive";
    const callback = vi.fn();
    whenPageRests(callback);
    vi.advanceTimersByTime(IDLE_FALLBACK_MS);
    expect(callback).not.toHaveBeenCalled();

    window.dispatchEvent(new Event("load"));
    vi.advanceTimersByTime(IDLE_FALLBACK_MS);

    expect(callback).toHaveBeenCalledOnce();
  });

  it("never calls back once the caller has gone", () => {
    const callback = vi.fn();
    whenPageRests(callback)();
    vi.advanceTimersByTime(IDLE_FALLBACK_MS);

    const idle = provideIdleCallback();
    whenPageRests(callback)();
    idle.becomeIdle();

    readyState = "interactive";
    whenPageRests(callback)();
    window.dispatchEvent(new Event("load"));
    idle.becomeIdle();

    expect(callback).not.toHaveBeenCalled();
  });
});
