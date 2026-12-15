import type { CSSProperties, ReactNode } from "react";

import { useTranslations } from "next-intl";

import { AiClientLogo } from "@/components/ai-connection/ai-client-logo";
import { Linkedin, Whatsapp } from "@/components/icons/channel-icon";
import { AppLink } from "@/components/shared/app-link";

type Drift = {
  children: ReactNode;
  href: string;
  id: string;
  label: string;
  path: readonly [x0: number, y0: number, x1: number, y1: number];
  seconds: number;
  delay: number;
  size: number;
  labelToward: "left" | "right";
};

// Each floating app tile is a link to the page about that connection (owner review 2026-12-15): hovering one holds it
// where it is, keyboard focus parks it at its resting place, and both lift it and show its label. The label runs into
// the free space beside the tile (`labelToward`), so it neither leaves the page nor covers the claim. The tiles only
// show from 80rem, beside the centred claim.
export function HomepageHeroDrift() {
  const t = useTranslations();
  const drifts: readonly Drift[] = [
    {
      children: <AiClientLogo className="size-[44%]" provider="chatgpt" />,
      delay: -8,
      href: "/docs/connect-custom-connector#chatgpt",
      id: "chatgpt",
      label: t("NavigationBar.public.providerChatGPT"),
      labelToward: "left",
      path: [14, 8, 6, 90],
      seconds: 30,
      size: 56,
    },
    {
      children: <AiClientLogo className="size-[44%]" provider="claude" />,
      delay: -2,
      href: "/features/claude-crm",
      id: "claude",
      label: t("NavigationBar.public.claudeCrm"),
      labelToward: "right",
      path: [2, 60, 11, 118],
      seconds: 32,
      size: 58,
    },
    {
      children: <Linkedin aria-hidden className="size-[44%]" size={24} />,
      delay: -3,
      href: "/features/linkedin-integration",
      id: "linkedin",
      label: t("NavigationBar.public.linkedinCrm"),
      labelToward: "right",
      path: [86, 10, 83, 92],
      seconds: 28,
      size: 54,
    },
    {
      children: <Whatsapp aria-hidden className="size-[44%]" size={24} />,
      delay: -16,
      href: "/features/whatsapp-integration",
      id: "whatsapp",
      label: t("NavigationBar.public.whatsappCrm"),
      labelToward: "left",
      path: [95, 38, 90, 108],
      seconds: 32,
      size: 56,
    },
  ];

  return (
    <div className="homepage-hero-drift" data-homepage-hero-drift="">
      {drifts.map(({ children, delay, href, id, label, labelToward, path, seconds, size }) => (
        <AppLink
          key={id}
          appearance="unstyled"
          aria-label={label}
          className="homepage-drift-tile"
          data-drift={id}
          data-homepage-drift-tile=""
          data-label={label}
          data-label-toward={labelToward}
          href={href}
          style={
            {
              "--drift-delay": `${delay}s`,
              "--drift-seconds": `${seconds}s`,
              "--drift-size": `${size}px`,
              "--drift-x0": `${path[0]}%`,
              "--drift-x1": `${path[2]}%`,
              "--drift-y0": `${path[1]}%`,
              "--drift-y1": `${path[3]}%`,
            } as CSSProperties
          }
        >
          {children}
        </AppLink>
      ))}
    </div>
  );
}
