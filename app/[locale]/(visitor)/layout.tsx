import { getLocale } from "next-intl/server";

import { PublicShell } from "@/app/[locale]/(public)/public-shell";
import { AppShell } from "@/app/components/navigation/app-shell";

export const dynamic = "force-dynamic";

export default async function VisitorLayout({ children }: { children: React.ReactNode }) {
  return (
    <AppShell displayLanguage={await getLocale()}>
      <PublicShell>{children}</PublicShell>
    </AppShell>
  );
}
