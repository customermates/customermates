import { beforeEach, describe, expect, it, vi } from "vitest";

const reads = vi.hoisted(() => ({ trash: vi.fn() }));

vi.mock("@/core/di", () => ({
  getQueryTrashInteractor: () => ({ invoke: reads.trash }),
}));

import { heldAgentAction } from "../agent-held-actions";
import { OUTBOUND_SEND_HELD, ROUTINE_RESTORE_HELD, ROUTINE_START_HELD } from "../gated-tools";
import { internalToolIdentity } from "../tool-identity";

const routineItemId = "00000000-0000-4000-8000-000000000001";
const recordItemId = "00000000-0000-4000-8000-000000000002";
const batchId = "00000000-0000-4000-8000-000000000003";
const otherBatchId = "00000000-0000-4000-8000-000000000004";

const trash = internalToolIdentity("manage_trash");
const holding = { holdOutbound: true };
const trashedRoutines = (items: { id: string; batchId: string }[], total = items.length) => ({
  ok: true,
  data: { total, items: items.map((item) => ({ ...item, kind: "routine", label: "Yearly outreach" })) },
});

describe("held agent actions", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("refuses a restore by item that brings a routine back, and lets a restore without one through", async () => {
    reads.trash.mockResolvedValueOnce(trashedRoutines([{ id: routineItemId, batchId }]));
    const withRoutine = { action: "restore", itemIds: [recordItemId, routineItemId] };

    expect(await heldAgentAction(trash, withRoutine, "chat", holding)).toBe(ROUTINE_RESTORE_HELD);
    expect(reads.trash).toHaveBeenCalledWith({
      kinds: ["routine"],
      itemIds: [recordItemId, routineItemId],
      page: 1,
      pageSize: 100,
    });

    reads.trash.mockResolvedValueOnce(trashedRoutines([]));
    expect(await heldAgentAction(trash, { action: "restore", itemIds: [recordItemId] }, "chat", holding)).toBeNull();
  });

  it("refuses a restore by batch when a routine in Trash belongs to that batch", async () => {
    reads.trash.mockResolvedValue(trashedRoutines([{ id: routineItemId, batchId }]));

    expect(await heldAgentAction(trash, { action: "restore", batchId }, "chat", holding)).toBe(ROUTINE_RESTORE_HELD);
    expect(reads.trash).toHaveBeenLastCalledWith({ kinds: ["routine"], page: 1, pageSize: 100 });
    expect(await heldAgentAction(trash, { action: "restore", batchId: otherBatchId }, "chat", holding)).toBeNull();
    expect(await heldAgentAction(trash, { action: "restore", batchId, itemIds: [recordItemId] }, "chat", holding)).toBe(
      ROUTINE_RESTORE_HELD,
    );
    expect(reads.trash).toHaveBeenLastCalledWith({ kinds: ["routine"], page: 1, pageSize: 100 });
  });

  it("reads further pages of routines in Trash for a batch and refuses when it cannot read them all", async () => {
    reads.trash
      .mockResolvedValueOnce(trashedRoutines([{ id: recordItemId, batchId: otherBatchId }], 150))
      .mockResolvedValueOnce(trashedRoutines([{ id: routineItemId, batchId }], 150));
    expect(await heldAgentAction(trash, { action: "restore", batchId }, "chat", holding)).toBe(ROUTINE_RESTORE_HELD);
    expect(reads.trash).toHaveBeenCalledTimes(2);

    reads.trash.mockReset();
    reads.trash.mockResolvedValue(trashedRoutines([{ id: recordItemId, batchId: otherBatchId }], 5000));
    expect(await heldAgentAction(trash, { action: "restore", batchId }, "chat", holding)).toBe(ROUTINE_RESTORE_HELD);
    expect(reads.trash).toHaveBeenCalledTimes(5);
  });

  it("refuses the restore when Trash cannot be read", async () => {
    reads.trash.mockResolvedValue({ ok: false, error: { issues: [] } });

    expect(await heldAgentAction(trash, { action: "restore", itemIds: [routineItemId] }, "chat", holding)).toBe(
      ROUTINE_RESTORE_HELD,
    );

    reads.trash.mockRejectedValue(new Error("Trash is down"));
    await expect(
      heldAgentAction(trash, { action: "restore", itemIds: [routineItemId] }, "chat", holding),
    ).rejects.toThrow("Trash is down");
  });

  it("does not read Trash without the hold, on another surface, for another action or without a selection", async () => {
    const restore = { action: "restore", itemIds: [routineItemId] };

    expect(await heldAgentAction(trash, restore, "chat")).toBeNull();
    expect(await heldAgentAction(trash, restore, "chat", { holdOutbound: false })).toBeNull();
    expect(await heldAgentAction(trash, restore, "routine", holding)).toBeNull();
    expect(await heldAgentAction(trash, restore, undefined, holding)).toBeNull();
    expect(await heldAgentAction(trash, { action: "preview", itemIds: [routineItemId] }, "chat", holding)).toBeNull();
    expect(await heldAgentAction(trash, { action: "restore" }, "chat", holding)).toBeNull();
    expect(
      await heldAgentAction(
        { source: "external-mcp", serverId: "acme", name: "manage_trash" },
        restore,
        "chat",
        holding,
      ),
    ).toBeNull();
    expect(reads.trash).not.toHaveBeenCalled();
  });

  it("keeps the holds on sends and on routine work", async () => {
    expect(
      await heldAgentAction(internalToolIdentity("send_email"), { to: ["ada@example.com"] }, "chat", holding),
    ).toBe(OUTBOUND_SEND_HELD);
    expect(await heldAgentAction(internalToolIdentity("manage_routines"), { action: "run_now" }, "chat", holding)).toBe(
      ROUTINE_START_HELD,
    );
    expect(await heldAgentAction(internalToolIdentity("send_email"), { to: ["ada@example.com"] }, "chat")).toBeNull();
    expect(reads.trash).not.toHaveBeenCalled();
  });
});
