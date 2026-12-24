import { Client } from "pg";

import { MINUTE_MS } from "@/core/utils/date";

export const SEED_LOCK_NAME = "customermates:synthetic-seed";

export const SEED_LOCK_WAIT_MS = 15 * MINUTE_MS;
export const SEED_LOCK_POLL_MS = 2_000;
export const SEED_LOCK_HEARTBEAT_MS = 20_000;

export type SeedLock = { release: () => Promise<void> };

export type SeedLockOptions = {
  waitMs?: number;
  pollMs?: number;
  heartbeatMs?: number;
  onWait?: (waitedMs: number) => void;
  onLost?: (error: Error) => void;
};

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function acquireSeedLock(connectionString: string, options: SeedLockOptions = {}): Promise<SeedLock> {
  const waitMs = options.waitMs ?? SEED_LOCK_WAIT_MS;
  const pollMs = options.pollMs ?? SEED_LOCK_POLL_MS;
  const heartbeatMs = options.heartbeatMs ?? SEED_LOCK_HEARTBEAT_MS;
  const client = new Client({ connectionString });
  let held = false;
  let closed = false;
  client.on("error", (error) => {
    if (held && !closed) options.onLost?.(error);
  });
  await client.connect();
  const started = Date.now();
  try {
    for (;;) {
      await client.query("BEGIN");
      const { rows } = await client.query<{ locked: boolean }>(
        "SELECT pg_try_advisory_xact_lock(hashtextextended($1, 0)) AS locked",
        [SEED_LOCK_NAME],
      );
      if (rows[0]?.locked) break;
      await client.query("ROLLBACK");
      const waited = Date.now() - started;
      if (waited >= waitMs)
        throw new Error(`Another seed has held the seed lock for ${Math.round(waited / 1000)} s; this run gave up`);
      options.onWait?.(waited);
      await pause(Math.min(pollMs, waitMs - waited));
    }
  } catch (error) {
    closed = true;
    await client.end().catch(() => undefined);
    throw error;
  }
  held = true;
  const heartbeat = setInterval(() => {
    client.query("SELECT 1").catch((error: Error) => {
      if (!closed) options.onLost?.(error);
    });
  }, heartbeatMs);
  heartbeat.unref();
  return {
    release: async () => {
      if (closed) return;
      closed = true;
      clearInterval(heartbeat);
      await client.query("ROLLBACK").catch(() => undefined);
      await client.end().catch(() => undefined);
    },
  };
}
