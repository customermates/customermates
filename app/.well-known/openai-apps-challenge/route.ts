import { env } from "@/env";

export const dynamic = "force-dynamic";

export function GET() {
  const challenge = env.OPENAI_APPS_CHALLENGE;
  if (!challenge) {
    return new Response("Not found", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }

  return new Response(challenge, {
    status: 200,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}
