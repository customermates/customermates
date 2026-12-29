"use server";

import type { ConnectChannel } from "@/ee/messaging/connect/connect-channels";

import { startConnectAccountAction } from "@/app/[locale]/(protected)/w/[workspace]/settings/(account)/channels/actions";

export async function startOnboardingChannelConnectAction(channel: ConnectChannel) {
  return startConnectAccountAction(channel, "onboarding");
}
