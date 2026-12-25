import type { SendWelcomeAndDemoInteractor } from "./send-welcome-and-demo.interactor";

import * as ErrorReporter from "@/core/observability/server";
import { runAfterResponse } from "@/core/utils/after-response";
import { env } from "@/env";

export class WelcomeEmailDispatcher {
  constructor(private readonly sendWelcome: Pick<SendWelcomeAndDemoInteractor, "invoke">) {}

  dispatch(userId: string): void {
    if (env.APP_MODE !== "cloud" || env.VERCEL_ENV === "preview") return;

    runAfterResponse(async () => {
      try {
        await this.sendWelcome.invoke({ userId });
      } catch (error) {
        ErrorReporter.captureException(error, { tags: { kind: "trial-welcome" } });
      }
    });
  }
}
