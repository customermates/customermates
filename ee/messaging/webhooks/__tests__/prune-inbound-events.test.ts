import { describe, expect, it, vi } from "vitest";

import { PruneInboundEventsInteractor } from "../prune-inbound-events.interactor";
import {
  INBOUND_EVENT_PRUNE_BATCH_LIMIT,
  INBOUND_EVENT_PRUNE_MAX_BATCHES,
  INBOUND_EVENT_RETENTION_DAYS,
  WEBHOOK_REPROCESS_MAX_AGE_DAYS,
} from "../webhook-event.repo";

const NOW = new Date("2026-12-11T09:00:00.000Z");

describe("PruneInboundEventsInteractor", () => {
  it("deletes provider events received before the retention window", async () => {
    const repo = { pruneInboundEventsUnscoped: vi.fn().mockResolvedValue(3) };

    const result = await new PruneInboundEventsInteractor(repo).invoke({ now: NOW });

    expect(result).toEqual({ pruned: 3 });
    expect(repo.pruneInboundEventsUnscoped).toHaveBeenCalledExactlyOnceWith({
      before: new Date(NOW.getTime() - INBOUND_EVENT_RETENTION_DAYS * 24 * 60 * 60 * 1000),
      limit: INBOUND_EVENT_PRUNE_BATCH_LIMIT,
    });
  });

  it("continues while a batch is full and stops after the first partial one", async () => {
    const repo = {
      pruneInboundEventsUnscoped: vi
        .fn()
        .mockResolvedValueOnce(INBOUND_EVENT_PRUNE_BATCH_LIMIT)
        .mockResolvedValueOnce(INBOUND_EVENT_PRUNE_BATCH_LIMIT)
        .mockResolvedValueOnce(7),
    };

    const result = await new PruneInboundEventsInteractor(repo).invoke({ now: NOW });

    expect(result).toEqual({ pruned: INBOUND_EVENT_PRUNE_BATCH_LIMIT * 2 + 7 });
    expect(repo.pruneInboundEventsUnscoped).toHaveBeenCalledTimes(3);
  });

  it("bounds one run, so a large backlog is drained over several days", async () => {
    const repo = { pruneInboundEventsUnscoped: vi.fn().mockResolvedValue(INBOUND_EVENT_PRUNE_BATCH_LIMIT) };

    await new PruneInboundEventsInteractor(repo).invoke({ now: NOW });

    expect(repo.pruneInboundEventsUnscoped).toHaveBeenCalledTimes(INBOUND_EVENT_PRUNE_MAX_BATCHES);
  });

  it("never deletes an event that the reprocessing job may still pick up", () => {
    expect(INBOUND_EVENT_RETENTION_DAYS).toBeGreaterThanOrEqual(WEBHOOK_REPROCESS_MAX_AGE_DAYS);
  });
});
