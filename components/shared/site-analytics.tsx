"use client";

import { Analytics } from "@vercel/analytics/next";

import { redactAnalyticsUrl } from "@/core/utils/analytics-redaction";
import { campaignParams } from "@/features/acquisition/campaign-link";

export function SiteAnalytics() {
  return <Analytics beforeSend={(event) => ({ ...event, url: redactAnalyticsUrl(event.url, campaignParams) })} />;
}
