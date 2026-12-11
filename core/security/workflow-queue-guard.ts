import { timingSafeEqual } from "node:crypto";

import { hmacSha256Hex, purposeSigningSecret } from "@/core/utils/hmac";

export const WORKFLOW_QUEUE_KEY_HEADER = "x-cm-workflow-queue-key";

type QueueOptions = { headers?: Record<string, string> };

type QueueHandler = (request: Request) => Promise<Response>;

type QueueWorld = {
  queue: (name: never, message: never, options?: never) => Promise<unknown>;
  createQueueHandler: (prefix: never, handler: never) => QueueHandler;
};

export function workflowQueueKey(authSecret: string | undefined): string {
  const secret = purposeSigningSecret("workflow-queue", authSecret);
  if (!secret) throw new Error("BETTER_AUTH_SECRET is required to protect the workflow queue");
  return hmacSha256Hex(secret, "queue-delivery");
}

function carriesKey(request: Request, key: string): boolean {
  const presented = new Uint8Array(Buffer.from(request.headers.get(WORKFLOW_QUEUE_KEY_HEADER) ?? "", "utf8"));
  const expected = new Uint8Array(Buffer.from(key, "utf8"));
  return presented.length === expected.length && timingSafeEqual(presented, expected);
}

export function guardWorkflowQueue<World extends QueueWorld>(world: World, key: string): World {
  const enqueue = (
    world.queue as unknown as (name: unknown, message: unknown, options: QueueOptions) => Promise<unknown>
  ).bind(world);
  const createHandler = (
    world.createQueueHandler as unknown as (prefix: unknown, handler: unknown) => QueueHandler
  ).bind(world);

  const queue = (name: unknown, message: unknown, options?: QueueOptions) =>
    enqueue(name, message, { ...options, headers: { ...options?.headers, [WORKFLOW_QUEUE_KEY_HEADER]: key } });

  const createQueueHandler = (prefix: unknown, handler: unknown): QueueHandler => {
    const deliver = createHandler(prefix, handler);
    return (request) =>
      carriesKey(request, key) ? deliver(request) : Promise.resolve(new Response(null, { status: 404 }));
  };

  return Object.assign(Object.create(Object.getPrototypeOf(world) as object) as World, world, {
    queue,
    createQueueHandler,
  });
}
