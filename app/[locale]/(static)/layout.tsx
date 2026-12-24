import { CampaignLinkCarrier } from "@/components/acquisition/campaign-link-carrier";
import { LemonSqueezyAffiliateScript } from "@/components/acquisition/lemon-squeezy-affiliate-script";
import { SiteAnalytics } from "@/components/shared/site-analytics";
import { Toaster } from "@/components/ui/sonner";
import { env } from "@/env";
import { MarketingShell } from "@/app/components/navigation/marketing-shell";
import { getGithubStarCount } from "@/components/marketing/github-stars";
import { pagePublicationOptions } from "@/features/templates/template-deployment";
import { hubVisibility } from "@/features/templates/template-publication";
import { enableMarketingShellLocale } from "@/i18n/static-locale";

type Props = {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
};

export const revalidate = 86400;

export default async function StaticLayout({ children, params }: Props) {
  const locale = await enableMarketingShellLocale(params);
  const templatesInNav = hubVisibility(locale, pagePublicationOptions()) === "indexable";
  const githubStars = await getGithubStarCount();

  return (
    <>
      <MarketingShell appMode={env.APP_MODE} githubStars={githubStars} templatesInNav={templatesInNav}>
        {children}
      </MarketingShell>

      <Toaster />

      {env.APP_MODE === "cloud" ? (
        <>
          <CampaignLinkCarrier />

          {env.VERCEL_ENV === "production" ? <SiteAnalytics /> : null}

          <LemonSqueezyAffiliateScript />
        </>
      ) : null}
    </>
  );
}
