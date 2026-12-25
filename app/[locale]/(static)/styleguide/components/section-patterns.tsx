import type { ReactNode } from "react";

import { Bot, Code2, Database, Inbox, PenLine } from "lucide-react";

import { PatternHeader, type PatternSpec } from "./pattern-header";

import { MarketingButton } from "@/components/marketing/marketing-button";
import { MarketingSection } from "@/components/marketing/marketing-section";
import { Step, Steps } from "@/components/marketing/process-steps";
import { ProductPanel, ProductWindow } from "@/components/marketing/product-window";
import { SectionHeader } from "@/components/marketing/section-header";
import { cn } from "@/core/utils/cn";

const CAPABILITIES = [
  {
    body: "Claude writes the record while you have the conversation.",
    icon: PenLine,
    title: "No data entry",
  },
  {
    body: "Run the community core yourself, or take the managed EU database.",
    icon: Database,
    title: "Open deployment",
  },
  {
    body: "REST and webhooks, documented, with an n8n community node.",
    icon: Code2,
    title: "Real API surface",
  },
  {
    body: "Claude, ChatGPT, Codex or Gemini over MCP. Bring the one you use.",
    icon: Bot,
    title: "Your AI client",
  },
];

const METRICS = [
  { figure: "01", label: "verified fact per cell" },
  { figure: "05", label: "cells across the wide rail" },
  { figure: "02", label: "columns before the large breakpoint" },
  { figure: "1px", label: "rules owned by the rail" },
  { figure: "100%", label: "full-width outer divider" },
];

const DECIDED = [
  "Surface, border and wash for every element",
  "Display and heading size at every width",
  "Container width, gutter and column count",
  "Radius, transition duration and easing",
];

const LEFT_TO_THE_PAGE = [
  "Which pattern each section takes",
  "Whether a section carries media",
  "The order the patterns appear in",
  "Every word on the page",
];

const STEPS = [
  {
    body: "Point Gemini at the Customermates MCP server and sign in once.",
    title: "Connect Gemini",
  },
  {
    body: "It connects as one of your users, so give that user a role with the read and write access you want it to have.",
    title: "Set what it may do",
  },
  {
    body: "Message drafts wait in the thread until you send them, and every change it makes lands on the audit trail.",
    title: "Review its work",
  },
];

type PatternMediaSlotProps = {
  aspect: "16:9" | "8:5" | "4:3";
  collapse: string;
  crop: string;
  placementRole: string;
};

const ASPECT_CLASS: Record<PatternMediaSlotProps["aspect"], string> = {
  "16:9": "aspect-hero",
  "8:5": "aspect-[8/5]",
  "4:3": "aspect-[4/3]",
};

function PatternMediaSlot({ aspect, collapse, crop, placementRole }: PatternMediaSlotProps) {
  const details = [
    ["Aspect", aspect],
    ["Role", placementRole],
    ["Crop", crop],
    ["Collapse", collapse],
  ] as const;

  return (
    <div
      aria-label={`Neutral media slot: ${aspect}, ${placementRole}`}
      className={cn(
        "flex min-h-64 w-full flex-col justify-between overflow-hidden rounded-(--mk-radius-lg) border border-dashed border-input bg-placeholder p-5",
        ASPECT_CLASS[aspect],
      )}
    >
      <span className="mk-eyebrow">Neutral media slot</span>

      <dl className="grid gap-x-5 gap-y-3 border-t border-border pt-4 sm:grid-cols-2">
        {details.map(([term, value]) => (
          <div key={term} className="min-w-0">
            <dt className="mk-caption font-mono">{term}</dt>

            <dd className="mt-1 text-sm leading-snug">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function CardIcon({ icon: Icon }: { icon: typeof Inbox }) {
  return (
    <span className="mk-icon-tile">
      <Icon aria-hidden className="size-4" strokeWidth={1.75} />
    </span>
  );
}

function MediaCard({
  body,
  icon,
  media,
  title,
}: {
  body: string;
  icon: typeof Inbox;
  media: PatternMediaSlotProps;
  title: string;
}) {
  return (
    <article className="mk-card overflow-hidden">
      <div className="border-b border-border p-3">
        <PatternMediaSlot {...media} />
      </div>

      <div className="p-6 sm:p-7">
        <CardIcon icon={icon} />

        <h3 className="mk-title mt-8">{title}</h3>

        <p className="mk-body mt-2">{body}</p>
      </div>
    </article>
  );
}

function PatternBlock({ children, ...spec }: PatternSpec & { children: ReactNode }) {
  return (
    <div className="w-full scroll-mt-28" id={spec.id}>
      <PatternHeader {...spec} />

      {children}
    </div>
  );
}

export function SectionPatterns() {
  return (
    <div className="w-full">
      <PatternBlock
        columns="1 → 2 at md"
        id="S-01"
        name="Feature pair, media-led"
        when="Two capabilities that each earn a picture"
      >
        <MarketingSection
          description="Email, LinkedIn, WhatsApp, Instagram and Telegram arrive in one surface, each message already attached to the contact and the deal it concerns."
          title="Every conversation lands on the record it belongs to"
        >
          <div className="grid gap-4 md:grid-cols-2">
            <MediaCard
              body="Threads from supported channels, each linked to the record it belongs to."
              icon={Inbox}
              media={{
                aspect: "8:5",
                collapse: "Cards stack before md",
                crop: "Recompose inside each card",
                placementRole: "Capability evidence",
              }}
              title="One inbox, five channels"
            />

            <MediaCard
              body="ChatGPT prepares the reply in your voice. It waits in the thread until you send it."
              icon={PenLine}
              media={{
                aspect: "8:5",
                collapse: "Cards stack before md",
                crop: "Recompose inside each card",
                placementRole: "Capability evidence",
              }}
              title="Drafts you approve"
            />
          </div>
        </MarketingSection>
      </PatternBlock>

      <PatternBlock
        columns="1 → 2 at sm → 4 at lg"
        id="S-02"
        name="Capability grid"
        when="Four or more short claims of equal weight"
      >
        <MarketingSection
          description="Four things change on day one."
          title="A CRM that stops asking you to maintain it"
        >
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {CAPABILITIES.map((item) => (
              <article key={item.title} className="mk-card p-6">
                <CardIcon icon={item.icon} />

                <h3 className="mk-title mt-8">{item.title}</h3>

                <p className="mk-body mt-2">{item.body}</p>
              </article>
            ))}
          </div>
        </MarketingSection>
      </PatternBlock>

      <PatternBlock
        columns="1 → 5 + 5 at lg, two columns of air between"
        id="S-03"
        name="Split, media trailing"
        when="One idea that needs a paragraph and a picture"
      >
        <MarketingSection>
          <div className="grid grid-cols-12 items-center gap-x-2 gap-y-10 sm:gap-x-4 lg:gap-x-6">
            <div className="col-span-12 lg:col-span-5">
              <SectionHeader
                align="start"
                description="Claude can use allowed CRM and inbox operations through MCP. You review its changes and drafts in Customermates."
                title="The record updates itself"
              >
                <div className="flex flex-wrap gap-3">
                  <MarketingButton arrow href="/auth/signup" size="lg">
                    Start a 14-day trial for 0€
                  </MarketingButton>

                  <MarketingButton href="/docs/mcp" size="lg" variant="secondary">
                    Read the MCP docs
                  </MarketingButton>
                </div>
              </SectionHeader>
            </div>

            <div className="col-span-12 lg:col-start-8 lg:col-end-13">
              <ProductPanel className="p-6 sm:p-8">
                <ProductWindow>
                  <PatternMediaSlot
                    aspect="4:3"
                    collapse="Moves below the copy before lg"
                    crop="No crop; composition reflows"
                    placementRole="Trailing explanation"
                  />
                </ProductWindow>
              </ProductPanel>
            </div>
          </div>
        </MarketingSection>
      </PatternBlock>

      <PatternBlock
        columns="1 → 5 + 5 at lg, media in the first row slot"
        id="S-04"
        name="Split, media leading"
        when="The alternate of S-03 — never two of the same handedness in a row"
      >
        <MarketingSection>
          <div className="grid grid-cols-12 items-center gap-x-2 gap-y-10 sm:gap-x-4 lg:gap-x-6">
            <div className="col-span-12 lg:col-span-5 lg:row-start-1">
              <ProductPanel className="p-6 sm:p-8">
                <ProductWindow>
                  <PatternMediaSlot
                    aspect="4:3"
                    collapse="Moves above the copy before lg"
                    crop="No crop; composition reflows"
                    placementRole="Leading explanation"
                  />
                </ProductWindow>
              </ProductPanel>
            </div>

            <div className="col-span-12 lg:col-start-8 lg:col-end-13 lg:row-start-1">
              <SectionHeader
                align="start"
                description="Gemini connects as a user and inherits the role of that user. Roles split reading from writing per record type, so a read-only role lets it read the pipeline without changing it."
                title="You decide what Gemini may touch"
              />
            </div>
          </div>
        </MarketingSection>
      </PatternBlock>

      <PatternBlock
        columns="2 → 5 at lg, unpaired fifth spans the mobile row"
        id="S-05"
        name="Proof rail"
        when="A small set of independently verified facts"
      >
        <MarketingSection className="border-y border-border py-0">
          <div className="grid grid-cols-2 lg:grid-cols-5">
            {METRICS.map((metric, index) => (
              <div
                key={metric.label}
                className={cn(
                  "px-5 py-10 sm:px-6 lg:px-7 lg:py-12",
                  index > 1 && "border-t border-border lg:border-t-0",
                  index % 2 === 1 && "border-l border-border",
                  index > 0 && "lg:border-l lg:border-border",
                  index === METRICS.length - 1 && "col-span-2 lg:col-span-1",
                )}
              >
                <p className="m-0 text-4xl font-medium tracking-tight lg:text-5xl">{metric.figure}</p>

                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{metric.label}</p>
              </div>
            ))}
          </div>
        </MarketingSection>
      </PatternBlock>

      <PatternBlock
        columns="1 → 2 at md"
        id="S-06"
        name="Two-column verdict"
        when="Two sets being weighed against each other"
      >
        <MarketingSection
          description="The system settles everything on the left. Everything on the right is still yours."
          title="What is decided once, and what is not"
        >
          <div className="grid gap-4 md:grid-cols-2">
            <div className="mk-card overflow-hidden">
              <div className="bg-foreground px-7 py-5">
                <h3 className="font-medium text-background">Decided by the system</h3>
              </div>

              <ul className="divide-y divide-border">
                {DECIDED.map((item) => (
                  <li key={item} className="px-7 py-4 text-sm">
                    {item}
                  </li>
                ))}
              </ul>
            </div>

            <div className="mk-card overflow-hidden">
              <div className="bg-muted px-7 py-5">
                <h3 className="font-medium">Left to the page</h3>
              </div>

              <ul className="divide-y divide-border">
                {LEFT_TO_THE_PAGE.map((item) => (
                  <li key={item} className="px-7 py-4 text-sm text-muted-foreground">
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </MarketingSection>
      </PatternBlock>

      <PatternBlock
        columns="wraps, centred"
        id="S-07"
        name="Channel strip"
        when="A set of marks that only needs to be recognised"
      >
        <MarketingSection>
          <div className="flex flex-col items-center gap-8 border-y border-border py-14">
            <p className="mk-caption">Channels a connected account can carry</p>

            <div className="flex flex-wrap items-center justify-center gap-2.5">
              {["Email", "LinkedIn", "WhatsApp", "Instagram", "Telegram"].map((channel) => (
                <span key={channel} className="mk-chip">
                  {channel}
                </span>
              ))}

              {["X", "Messenger"].map((channel) => (
                <span
                  key={channel}
                  className="mk-chip border border-dashed border-input bg-transparent text-muted-foreground shadow-none"
                >
                  {channel}
                </span>
              ))}
            </div>

            <p className="mk-caption">A dashed rim means conceptual, not connected</p>
          </div>
        </MarketingSection>
      </PatternBlock>

      <PatternBlock
        columns="One vertical rail at every width"
        id="S-08"
        name="Numbered sequence"
        when="Steps that only make sense in order"
      >
        <MarketingSection description="Three steps, once." title="How the connection is set up">
          <Steps data-step-progress className="mt-(--mk-header-gap) mb-0 max-w-3xl">
            {STEPS.map((step, index) => (
              <Step key={step.title} id={`S-08-step-${index + 1}`} title={step.title}>
                <p>{step.body}</p>
              </Step>
            ))}
          </Steps>
        </MarketingSection>
      </PatternBlock>

      <PatternBlock
        columns="centred, measure capped at 3xl"
        id="S-09"
        name="Pull quote"
        when="One sentence that carries a section on its own"
      >
        <MarketingSection>
          <figure className="mx-auto flex max-w-3xl flex-col items-center border-y border-border py-16 text-center">
            <blockquote className="m-0">
              <p className="mk-display">A wash carries state, never resting elevation.</p>
            </blockquote>

            <figcaption className="mk-caption mt-8">
              The rule every surface decision on this page comes back to
            </figcaption>
          </figure>
        </MarketingSection>
      </PatternBlock>

      <PatternBlock columns="full container width" id="S-10" name="Product proof" when="A real capture is the argument">
        <MarketingSection>
          <ProductWindow>
            <PatternMediaSlot
              aspect="16:9"
              collapse="Remains full width at every breakpoint"
              crop="Full frame; product chrome remains visible"
              placementRole="Explicit local product evidence"
            />
          </ProductWindow>
        </MarketingSection>
      </PatternBlock>

      <PatternBlock columns="stacked, measure capped" id="S-11" name="Closing panel" when="The last thing on the page">
        <MarketingSection>
          <div
            data-reveal
            className="mk-card-raised mx-auto max-w-(--mk-panel) px-6 py-14 text-center sm:px-12 sm:py-20"
          >
            <p className="mk-eyebrow">Closing panel</p>

            <h3 className="mk-display mx-auto mt-3 max-w-160">One panel ends every page</h3>

            <p className="mk-lede mx-auto mt-5">
              CTASection builds it: a raised card with one heading, one sentence, two buttons and a hint.
            </p>

            <div className="mt-9 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
              <MarketingButton arrow href="#S-11" size="lg">
                Primary action
              </MarketingButton>

              <MarketingButton href="#S-11" size="lg" variant="secondary">
                Secondary action
              </MarketingButton>
            </div>

            <p className="mk-caption mt-5">Structure only · no logo or marketing artwork</p>
          </div>
        </MarketingSection>
      </PatternBlock>
    </div>
  );
}
