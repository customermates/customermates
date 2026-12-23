"use client";

import { useEffect, useState } from "react";

import { campaignParams, pathWithCampaign, type CampaignParam } from "@/features/acquisition/campaign-link";

let campaignOfVisit: readonly CampaignParam[] = [];

function campaignOfReferrer(): readonly CampaignParam[] {
  try {
    const referrer = new URL(document.referrer);
    return referrer.origin === window.location.origin ? campaignParams(referrer.search) : [];
  } catch {
    return [];
  }
}

export function rememberVisitCampaign(): readonly CampaignParam[] {
  const onPage = campaignParams(window.location.search);
  if (onPage.length > 0) campaignOfVisit = onPage;
  else if (campaignOfVisit.length === 0) campaignOfVisit = campaignOfReferrer();
  return campaignOfVisit;
}

export function usePathWithVisitCampaign(path: string): string {
  const [pathOfVisit, setPathOfVisit] = useState(path);

  useEffect(() => setPathOfVisit(pathWithCampaign(path, rememberVisitCampaign())), [path]);

  return pathOfVisit;
}
