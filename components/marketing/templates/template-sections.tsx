import type { TemplateLocale, TemplatePageText, TemplateSpec } from "@/features/templates/template-spec.schema";

import { getTranslations } from "next-intl/server";

import { AppChip } from "@/components/chip/app-chip";
import { AppLink } from "@/components/shared/app-link";
import { MarketingCardGrid } from "@/components/marketing/marketing-card-grid";
import { MarketingSection } from "@/components/marketing/marketing-section";
import { Step, Steps } from "@/components/marketing/process-steps";
import { resolveTemplateRule, templateCountry, templateRuleText } from "@/features/templates/template-rule-variants";
import { formattingTagFor, marketingLocaleOrDefault } from "@/i18n/locale-registry";

import { TemplateCopyPrompt } from "./template-copy-prompt";
import { TemplateStructure } from "./template-structure";

export async function TemplateStepsSection({ signupHref }: { signupHref: string }) {
  const t = await getTranslations("TemplatePages");

  return (
    <MarketingSection className="mk-section-tight" headerAlign="start" id="steps" title={t("stepsTitle")}>
      <Steps className="mt-(--mk-header-gap) max-w-2xl">
        <Step title={t("step1Title")}>
          <p>{t("step1Body")}</p>

          <p>
            <AppLink appearance="inline" href={signupHref}>
              {t("step1Link")}
            </AppLink>
          </p>
        </Step>

        <Step title={t("step2Title")}>
          <p>{t("step2Body")}</p>
        </Step>

        <Step title={t("step3Title")}>
          <p>{t("step3Body")}</p>
        </Step>
      </Steps>
    </MarketingSection>
  );
}

export async function TemplatePromptSection({ prompt }: { prompt: string }) {
  const t = await getTranslations("TemplatePages");

  return (
    <MarketingSection
      className="mk-section-tight scroll-mt-[var(--toc-anchor-offset)]"
      description={t("promptLead")}
      headerAlign="start"
      id="prompt"
      title={t("promptTitle")}
    >
      <TemplateCopyPrompt
        labels={{
          copied: t("copied"),
          copy: t("copy"),
          failed: t("copyFailed"),
          promptLabel: t("promptTitle"),
        }}
        prompt={prompt}
      />

      <p className="mt-4 text-sm text-muted-foreground" data-template-own-instance="">
        {t("promptOwnInstance")}
      </p>
    </MarketingSection>
  );
}

export async function TemplateCreatesSection({ spec, text }: { spec: TemplateSpec; text: TemplateLocale }) {
  const t = await getTranslations("TemplatePages");
  const counts = [
    t("countLists", { count: spec.lists.length }),
    t("countFields", { count: spec.fields.length + spec.stages.length + spec.calculations.length }),
    t("countViews", { count: spec.views.length }),
    t("countWidgets", { count: spec.widgets.length }),
    t("countRules", { count: spec.followUpRules.length }),
  ];

  return (
    <MarketingSection
      className="mk-section-tight"
      description={t("createsLead")}
      headerAlign="start"
      id="creates"
      title={t("createsTitle")}
    >
      <ul className="mb-8 flex flex-wrap gap-2" data-template-counts="">
        {counts.map((count) => (
          <li key={count}>
            <AppChip variant="secondary">{count}</AppChip>
          </li>
        ))}
      </ul>

      <TemplateStructure
        labels={{
          moreFields: (count) => t("moreFields", { count }),
          stages: t("stagesTitle"),
          views: t("viewsTitle"),
          widgets: t("widgetsTitle"),
        }}
        spec={spec}
        text={text}
      />
    </MarketingSection>
  );
}

export async function TemplateRoutineSection({
  page,
  spec,
  text,
}: {
  page: TemplatePageText;
  spec: TemplateSpec;
  text: TemplateLocale;
}) {
  const t = await getTranslations("TemplatePages");
  const country = templateCountry(text.locale);

  return (
    <MarketingSection
      className="mk-section-tight"
      description={t("routineLead")}
      headerAlign="start"
      id="routine"
      title={page.routine.title}
    >
      <ol className="mb-10 grid grid-cols-1 gap-3 md:grid-cols-2" data-template-routine="">
        {page.routine.steps.map((step, index) => (
          <li key={step} className="mk-card flex items-start gap-4 p-5">
            <span className="mk-icon-tile shrink-0">{index + 1}</span>

            <p className="pt-1 text-sm leading-6 text-foreground">{step}</p>
          </li>
        ))}
      </ol>

      {spec.followUpRules.length > 0 ? (
        <>
          <h3 className="mk-eyebrow mb-4">{t("rulesTitle")}</h3>

          <ul className="grid grid-cols-1 gap-3 md:grid-cols-2" data-template-rules="">
            {spec.followUpRules.map((declared) => {
              const rule = resolveTemplateRule(declared, country);
              const declaredCopy = text.rules[declared.key];
              const copy = declaredCopy ? templateRuleText(declaredCopy, declared, country) : null;

              return (
                <li key={rule.key} className="mk-card flex flex-col gap-2 p-5">
                  <p className="text-sm font-semibold">{copy?.title}</p>

                  {copy?.description ? <p className="text-sm leading-6 text-subdued">{copy.description}</p> : null}

                  <p className="mt-auto flex flex-wrap gap-1.5 pt-2">
                    <AppChip variant="secondary">{rule.needs === "today" ? t("ruleAgent") : t("ruleEngine")}</AppChip>

                    <AppChip variant="secondary">
                      {rule.dueOffsetDays > 0 ? t("ruleDueAfter", { days: rule.dueOffsetDays }) : t("ruleDueSame")}
                    </AppChip>
                  </p>
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
    </MarketingSection>
  );
}

export async function TemplateKnowledgeSection({ spec, text }: { spec: TemplateSpec; text: TemplateLocale }) {
  if (spec.knowledgePages.length === 0) return null;

  const t = await getTranslations("TemplatePages");

  return (
    <MarketingSection
      className="mk-section-tight"
      description={t("knowledgeLead")}
      headerAlign="start"
      id="knowledge"
      title={t("knowledgeTitle")}
    >
      <MarketingCardGrid data-template-pages="">
        {spec.knowledgePages.map((entry) => {
          const copy = text.knowledgePages[entry.key];
          return (
            <li key={entry.key} className="mk-card p-5">
              <h3 className="text-base font-semibold">{copy?.title}</h3>

              <ul className="mt-3 list-disc ps-5 text-sm leading-6 text-subdued">
                {(copy?.sections ?? []).map((section) => (
                  <li key={section}>{section}</li>
                ))}
              </ul>
            </li>
          );
        })}
      </MarketingCardGrid>
    </MarketingSection>
  );
}

export async function TemplateLimitsSection({ page }: { page: TemplatePageText }) {
  const t = await getTranslations("TemplatePages");

  return (
    <MarketingSection
      className="mk-section-tight"
      description={t("limitsLead")}
      headerAlign="start"
      id="limits"
      title={t("limitsTitle")}
    >
      <ul className="mk-card flex flex-col gap-3 p-6 text-sm leading-6 text-foreground" data-template-limits="">
        {page.limits.map((limit) => (
          <li key={limit} className="ps-1">
            {limit}
          </li>
        ))}
      </ul>
    </MarketingSection>
  );
}

function addressOf(url: string): string {
  const { hostname, pathname } = new URL(url);
  return `${hostname.replace(/^www\./u, "")}${pathname.replace(/\/$/u, "")}`;
}

export async function TemplateSourcesSection({ locale, spec }: { locale: string; spec: TemplateSpec }) {
  const t = await getTranslations("TemplatePages");
  const format = new Intl.DateTimeFormat(formattingTagFor(marketingLocaleOrDefault(locale)), {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
    year: "numeric",
  });

  return (
    <MarketingSection
      className="mk-section-tight"
      description={t("sourcesLead")}
      headerAlign="start"
      id="sources"
      title={t("sourcesTitle")}
    >
      <ul className="flex flex-col gap-2 text-sm" data-template-sources="">
        {spec.sources.map((source) => (
          <li key={source.url} className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <AppLink
              external
              appearance="inline"
              className="wrap-anywhere"
              href={source.url}
              rel="noopener noreferrer"
              target="_blank"
            >
              {addressOf(source.url)}
            </AppLink>

            <time className="text-xs text-subdued" dateTime={source.checkedOn}>
              {t("sourceChecked", { date: format.format(new Date(`${source.checkedOn}T00:00:00Z`)) })}
            </time>
          </li>
        ))}
      </ul>
    </MarketingSection>
  );
}

export async function TemplatePairedSection({
  demoHref,
  pairedHref,
  pairedName,
}: {
  demoHref: string | null;
  pairedHref: string | null;
  pairedName: string | null;
}) {
  if (!pairedHref || !pairedName) return null;

  const t = await getTranslations("TemplatePages");

  return (
    <MarketingSection className="mk-section-tight" headerAlign="start" id="paired" title={t("pairedTitle")}>
      <div className="mk-card flex flex-col gap-3 p-6 text-sm leading-6" data-template-paired="">
        <p>{t("pairedBody", { name: pairedName })}</p>

        <p className="flex flex-wrap gap-x-6 gap-y-2">
          <AppLink appearance="inline" href={pairedHref}>
            {t("pairedLink", { name: pairedName })}
          </AppLink>

          {demoHref ? (
            <AppLink external appearance="inline" href={demoHref} rel="nofollow noopener noreferrer" target="_blank">
              {t("demoLink")}
            </AppLink>
          ) : null}
        </p>
      </div>
    </MarketingSection>
  );
}
