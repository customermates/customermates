import * as ErrorReporter from "@/core/observability/server";

export async function sendClaimedEmail(args: {
  kind: string;
  send: () => Promise<boolean>;
  release: () => Promise<unknown>;
}): Promise<boolean> {
  let sent = false;
  try {
    sent = await args.send();
  } catch (error) {
    ErrorReporter.captureException(error, { tags: { kind: args.kind } });
  }
  if (!sent) await args.release();
  return sent;
}
