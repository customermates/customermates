import type { CSSProperties, ReactNode } from "react";
import { MateOrb } from "@/components/mate/mate-orb";
import type { HomepagePillars as HomepagePillarsContent } from "@/core/fumadocs/schemas/homepage";

import { BookOpen, Bot, Database, Inbox } from "lucide-react";

import { AiClientLogo } from "@/components/ai-connection/ai-client-logo";
import { HeadingText } from "@/components/marketing/heading-text";
import { InView } from "@/components/marketing/in-view";
import { MarketingSection } from "@/components/marketing/marketing-section";
import { SectionHeader } from "@/components/marketing/section-header";
import { Google, Instagram, Linkedin, Outlook, Telegram, Whatsapp } from "@/components/icons/channel-icon";

import { HomepageMateBubble } from "./homepage-mate-bubble";
import { AgentsScene, DataScene, InboxScene, KnowledgeScene } from "./homepage-pillar-scenes";

const AGENT_LOGOS = ["claude", "chatgpt", "cursor"] as const;

const CHANNEL_ICONS = [Linkedin, Google, Outlook, Whatsapp, Instagram, Telegram] as const;

type PillarId = "agents" | "data" | "inbox" | "knowledge";

type StackCardProps = {
  bubble: string;
  children: ReactNode;
  description: string;
  icon: ReactNode;
  id: PillarId;
  index: number;
  plan: string;
  title: string;
};

function StackCard({ bubble, children, description, icon, id, index, plan, title }: StackCardProps) {
  return (
    <li className="mk-fan-card" data-pillar={id} id={id} style={{ "--fan-index": index } as CSSProperties}>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2.5">
          <span aria-hidden className="mk-icon-tile">
            {icon}
          </span>

          <span className="mk-badge mk-badge-strong">{plan}</span>
        </div>

        <h3 className="mk-fan-title mt-5">
          <HeadingText text={title} />
        </h3>

        <p className="mk-body mt-3 max-w-120">{description}</p>
      </div>

      <div
        aria-hidden
        className="mk-fan-visual relative max-lg:mt-3 max-sm:px-3.5 max-sm:pt-4 max-sm:pb-3.5"
        data-kind="panel"
      >
        <HomepageMateBubble className="homepage-mate-bubble-inline">{bubble}</HomepageMateBubble>

        <InView amount={0.3}>{children}</InView>
      </div>
    </li>
  );
}

export function HomepagePillars({ pillars }: { pillars: HomepagePillarsContent }) {
  const { agents, data, inbox, knowledge, scenes } = pillars;

  return (
    <MarketingSection className="mk-section" id="pillars">
      <SectionHeader description={pillars.description} eyebrow={pillars.eyebrow} title={pillars.title} />

      <ol className="mk-fan">
        <StackCard
          bubble={agents.bubble}
          description={agents.description}
          icon={<Bot className="size-4" />}
          id="agents"
          index={0}
          plan={agents.plan}
          title={agents.title}
        >
          <div className="grid grid-cols-4 gap-2">
            <span data-active className="homepage-pillar-tile">
              <MateOrb className="size-6" />
            </span>

            {AGENT_LOGOS.map((provider) => (
              <span key={provider} className="homepage-pillar-tile">
                <AiClientLogo className="size-5" provider={provider} />
              </span>
            ))}
          </div>

          <AgentsScene scene={scenes.agents} />
        </StackCard>

        <StackCard
          bubble={inbox.bubble}
          description={inbox.description}
          icon={<Inbox className="size-4" />}
          id="inbox"
          index={1}
          plan={inbox.plan}
          title={inbox.title}
        >
          <div className="grid grid-cols-6 gap-2">
            {CHANNEL_ICONS.map((Icon, index) => (
              <span key={Icon.displayName} className="homepage-pillar-tile" data-active={index === 0 || undefined}>
                <Icon className="size-4" size={16} />
              </span>
            ))}
          </div>

          <InboxScene scene={scenes.inbox} />
        </StackCard>

        <StackCard
          bubble={data.bubble}
          description={data.description}
          icon={<Database className="size-4" />}
          id="data"
          index={2}
          plan={data.plan}
          title={data.title}
        >
          <DataScene scene={scenes.data} />
        </StackCard>

        <StackCard
          bubble={knowledge.bubble}
          description={knowledge.description}
          icon={<BookOpen className="size-4" />}
          id="knowledge"
          index={3}
          plan={knowledge.plan}
          title={knowledge.title}
        >
          <KnowledgeScene scene={scenes.knowledge} />
        </StackCard>
      </ol>
    </MarketingSection>
  );
}
