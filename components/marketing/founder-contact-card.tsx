import { ArrowUpRight } from "lucide-react";
import { useTranslations } from "next-intl";

import { ThemedImage } from "@/components/shared/themed-image";
import { AppLink } from "@/components/shared/app-link";
import { Button } from "@/components/ui/button";
import { cn } from "@/core/utils/cn";

type Props = {
  className?: string;
};

function FounderIdentity({ subtitle }: { subtitle: string }) {
  return (
    <div className="flex items-center gap-3">
      <ThemedImage
        aria-hidden
        alt=""
        className="size-9 shrink-0 rounded-lg"
        height={800}
        sizes="36px"
        src="benjamin-wagner.png"
        width={800}
      />

      <div className="min-w-0">
        <p className="truncate text-sm font-medium">Benjamin Wagner</p>

        <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>
      </div>
    </div>
  );
}

export function FounderContactCard({ className }: Props) {
  const t = useTranslations();
  const subtitle = t("ContactPage.highlights.personal.title");

  return (
    <section
      data-founder-contact
      aria-label={subtitle}
      className={cn("rounded-lg border border-border bg-background p-4", className)}
      data-founder-contact-variant="note"
    >
      <FounderIdentity subtitle={subtitle} />

      <p className="mt-3 text-xs leading-5 text-muted-foreground">{t("ContactPage.highlights.personal.body")}</p>

      <Button asChild className="mt-2 h-auto justify-start px-0 py-1 text-xs has-[>svg]:px-0" size="xs" variant="link">
        <AppLink appearance="unstyled" href="/contact" prefetch={false}>
          {t("Common.actions.contact")}

          <ArrowUpRight aria-hidden className="size-3.5" />
        </AppLink>
      </Button>
    </section>
  );
}
