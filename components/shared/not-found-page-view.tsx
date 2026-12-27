import { getTranslations } from "next-intl/server";

import { AppCard } from "@/components/card/app-card";
import { AppCardBody } from "@/components/card/app-card-body";
import { AppCardFooter } from "@/components/card/app-card-footer";
import { CardHeroHeader } from "@/components/card/card-hero-header";
import { AppLink } from "@/components/shared/app-link";
import { CenteredCardPage } from "@/components/shared/centered-card-page";
import { MarketingButton } from "@/components/marketing/marketing-button";
import { MarketingContainer } from "@/components/marketing/marketing-container";
import { SectionHeader } from "@/components/marketing/section-header";
import { Button } from "@/components/ui/button";

type Props = {
  locale?: string;
  variant?: "card" | "marketing";
};

export async function NotFoundPageView({ locale, variant = "card" }: Props = {}) {
  const t = await getTranslations(locale ? { locale } : undefined);

  if (variant === "marketing") {
    return (
      <section className="w-full flex-1 bg-background" data-not-found="marketing">
        <title>{t("NotFoundPage.documentTitle")}</title>

        <meta content="noindex" name="robots" />

        <MarketingContainer className="pt-6 pb-20 sm:pt-11 sm:pb-28">
          <SectionHeader
            align="start"
            as="h1"
            description={t("NotFoundPage.body")}
            eyebrow="404"
            title={t("NotFoundPage.title")}
          >
            <div className="flex flex-col gap-3 sm:flex-row">
              <MarketingButton href="/" size="lg">
                {t("NotFoundPage.ctaLabel")}
              </MarketingButton>

              <MarketingButton href="/contact" size="lg" variant="secondary">
                {t("Common.actions.contact")}
              </MarketingButton>
            </div>
          </SectionHeader>
        </MarketingContainer>
      </section>
    );
  }

  return (
    <CenteredCardPage>
      <title>{t("NotFoundPage.documentTitle")}</title>

      <meta content="noindex" name="robots" />

      <AppCard className="max-w-md">
        <CardHeroHeader subtitle="404" title={t("NotFoundPage.title")} />

        <AppCardBody>
          <p className="text-x-sm text-center">{t("NotFoundPage.body")}</p>
        </AppCardBody>

        <AppCardFooter>
          <Button asChild className="w-full">
            <AppLink href="/dashboard">{t("NotFoundPage.dashboardLabel")}</AppLink>
          </Button>
        </AppCardFooter>
      </AppCard>
    </CenteredCardPage>
  );
}
