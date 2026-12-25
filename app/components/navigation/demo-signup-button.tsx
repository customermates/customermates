"use client";

import { ArrowRight } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { useSidebar } from "@/components/ui/sidebar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { CLOUD_ORIGIN } from "@/core/config/brand";
import { withCampaignParams } from "@/features/acquisition/campaign-link";
import { cloudMateSignupUrl } from "@/features/onboarding-templates/cloud-signup-url";

let firstDemoUrl: string | null = null;

export function DemoSignupButton() {
  const t = useTranslations();
  const locale = useLocale();
  const { isMobile, state } = useSidebar();
  const [href, setHref] = useState<string | null>(null);

  useEffect(() => {
    if (window.self !== window.top) return;
    firstDemoUrl ??= window.location.href;
    setHref(withCampaignParams(cloudMateSignupUrl(locale), firstDemoUrl, { signupOrigins: [CLOUD_ORIGIN] }));
  }, [locale]);

  if (!href) return null;

  return (
    <div className="flex flex-col gap-1.5">
      <p className="px-2 text-center text-xs text-muted-foreground group-data-[collapsible=icon]:hidden">
        {t("DemoSignup.note")}
      </p>

      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            asChild
            className="h-auto min-h-8 w-full py-1.5 text-center text-balance whitespace-normal has-[>svg]:px-2"
            size="sm"
            variant="ink"
          >
            <a data-demo-signup="" href={href}>
              <span className="group-data-[collapsible=icon]:sr-only">{t("DemoSignup.cta")}</span>

              <ArrowRight aria-hidden />
            </a>
          </Button>
        </TooltipTrigger>

        <TooltipContent align="center" hidden={state !== "collapsed" || isMobile} side="right">
          {t("DemoSignup.cta")}
        </TooltipContent>
      </Tooltip>
    </div>
  );
}
