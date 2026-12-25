import type { CSSProperties, ReactNode } from "react";
import { Send } from "lucide-react";

import { cn } from "@/core/utils/cn";
import type { ContentLocale } from "@/i18n/locale-registry";

import { assetLocaleFor, contentLocaleOrDefault } from "@/i18n/locale-registry";

import {
  VISUAL_PERSON_FIXTURES,
  VISUAL_PROVIDER_FIXTURES,
  VISUAL_RECORD_FIXTURES,
  type VisualAgentProviderFixtureId,
  type VisualPersonFixtureId,
  type VisualProviderFixtureId,
  type VisualRecordFixtureId,
  type VisualStatusFixtureId,
} from "./native-fixtures";
import {
  NativeAgentProviderIdentity,
  NativeStatusBadge,
  nativeStatusLabel,
  PersonAvatar,
  PersonIdentity,
  ProviderMark,
} from "./native-visual-primitives";
import { type GoldenVisualBrief, validateGoldenVisualBrief } from "./goldens";
import type { VisualPlacement } from "./visual-contract";
import {
  GOLDEN_LAYOUT,
  authoredConnectorPath,
  type AuthoredConnector,
  type NormalizedBox,
  type NormalizedPoint,
} from "./golden-story-visual-layout";
import { VisualArtboard } from "./visual-artboard";

export type GoldenStoryVisualTheme = "light" | "dark";

type GoldenStoryVisualProps = {
  brief: GoldenVisualBrief;
  placement: VisualPlacement;
  theme: GoldenStoryVisualTheme;
};

const ARTBOARD_ASPECT: Record<VisualPlacement, string> = {
  narrow: "aspect-[3/4]",
  split: "aspect-[4/5]",
  wide: "aspect-hero",
};

const DETAIL_DENSITY: Record<VisualPlacement, "context" | "essential" | "full"> = {
  narrow: "essential",
  split: "context",
  wide: "full",
};

const FOCUS_FOCAL_POSITION: Record<VisualPlacement, string> = {
  narrow: "right-[2%] bottom-[8%] w-[88%]",
  split: "right-[3%] bottom-[7%] w-[86%]",
  wide: "right-[3%] top-[17%] w-[49%]",
};

function normalizedBoxStyle(box: NormalizedBox): CSSProperties {
  return {
    height: box.height === undefined ? undefined : `${box.height}%`,
    left: `${box.x}%`,
    top: `${box.y}%`,
    width: `${box.width}%`,
  };
}

function normalizedCenterStyle(point: NormalizedPoint): CSSProperties {
  return {
    left: `${point.x}%`,
    top: `${point.y}%`,
    transform: "translate(-50%, -50%)",
  };
}

function DepthPlane({
  children,
  className,
  depth,
  style,
}: {
  children: ReactNode;
  className?: string;
  depth: 1 | 2 | 3;
  style?: CSSProperties;
}) {
  return (
    <div className={className} data-depth-plane={depth} style={style}>
      {children}
    </div>
  );
}

function AmbientField({ placement }: { placement: VisualPlacement }) {
  return (
    <DepthPlane className="pointer-events-none absolute inset-0" depth={1}>
      <div
        className={cn(
          "absolute rounded-full bg-foreground/[0.05] blur-3xl",
          placement === "wide" ? "right-[8%] top-[8%] size-[54%]" : "-right-[18%] bottom-[4%] size-[82%]",
        )}
      />
    </DepthPlane>
  );
}

function FocalPlane({ children, className, style }: { children: ReactNode; className: string; style?: CSSProperties }) {
  return (
    <DepthPlane className={cn("absolute", className)} depth={3} style={style}>
      <div data-focal-object="true">{children}</div>
    </DepthPlane>
  );
}

function SourceMark({
  active,
  placement,
  subject,
}: {
  active: boolean;
  placement: VisualPlacement;
  subject: GoldenVisualBrief["supportingSubjects"][number];
}) {
  const provider = subject.fixtures?.provider;
  if (!provider) throw new Error(`${subject.id} needs a provider fixture`);
  const person = subject.fixtures?.person;
  const providerFixture = VISUAL_PROVIDER_FIXTURES[provider];

  return (
    <div
      className={cn(
        "relative flex items-center border bg-card shadow-sm",
        placement === "wide" && active ? "gap-2 rounded-xl py-2 pr-2.5 pl-2" : "justify-center rounded-full",
        active
          ? placement === "wide"
            ? "min-h-12 min-w-12 border-border shadow-lg shadow-black/10"
            : "size-12 border-border shadow-lg shadow-black/10"
          : "size-10 border-border opacity-75",
      )}
      data-active-source={active ? "true" : undefined}
      data-visual-subject={subject.id}
    >
      <span className="grid size-8 shrink-0 place-items-center rounded-full border border-border bg-background">
        <ProviderMark provider={provider} size={active ? 21 : 19} />
      </span>

      {active && person && placement === "wide" ? (
        <span className="flex min-w-0 items-center gap-1.5">
          <PersonAvatar person={person} size={24} />

          <span className="max-w-20 text-[10px] leading-tight font-medium">{VISUAL_PERSON_FIXTURES[person].name}</span>
        </span>
      ) : null}

      <span className="sr-only">{providerFixture.name}</span>

      {active ? (
        <span className="absolute -right-0.5 -bottom-0.5 size-2 rounded-full bg-foreground ring-2 ring-card" />
      ) : null}
    </div>
  );
}

function ConnectorLayer({
  connectors,
  subjectPrefix,
}: {
  connectors: readonly AuthoredConnector[];
  subjectPrefix: string;
}) {
  return (
    <svg
      aria-hidden="true"
      className="absolute inset-0 size-full text-border-strong"
      fill="none"
      preserveAspectRatio="none"
      viewBox="0 0 100 100"
    >
      {connectors.map((connector, index) => (
        <path
          key={`${connector.source.x}:${connector.source.y}:${connector.target.x}:${connector.target.y}`}
          d={authoredConnectorPath(connector)}
          data-connector-source={`${connector.source.x},${connector.source.y}`}
          data-connector-target={`${connector.target.x},${connector.target.y}`}
          data-visual-subject={`${subjectPrefix}-${index + 1}`}
          pathLength="1"
          stroke="currentColor"
          strokeLinecap="butt"
          strokeOpacity={index === 0 ? 0.72 : 0.32}
          strokeWidth={index === 0 ? 1.25 : 1}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  );
}

function convergeGoldenConnectors(placement: VisualPlacement, count: number) {
  const connectors = GOLDEN_LAYOUT.converge[placement].connectors;
  if (count === 2) return connectors[2];
  if (count === 3) return connectors[3];
  throw new Error("Converge connector geometry supports two or three sources");
}

function ConvergeSupports({
  placement,
  subjects,
}: {
  placement: VisualPlacement;
  subjects: GoldenVisualBrief["supportingSubjects"];
}) {
  const connectors = convergeGoldenConnectors(placement, subjects.length);

  return (
    <DepthPlane className="absolute inset-0" depth={2}>
      <ConnectorLayer connectors={connectors} subjectPrefix="connector" />

      {subjects.map((subject, index) => {
        const connector = connectors[index];
        if (!connector) throw new Error(`${subject.id} is missing authored connector geometry`);

        return (
          <div key={subject.id} className="absolute" style={normalizedCenterStyle(connector.source)}>
            <SourceMark active={Boolean(subject.fixtures?.person)} placement={placement} subject={subject} />
          </div>
        );
      })}
    </DepthPlane>
  );
}

function RecordAnchor({
  label,
  person,
  placement,
  provider,
}: {
  label?: string;
  person: VisualPersonFixtureId;
  placement: VisualPlacement;
  provider: VisualProviderFixtureId;
}) {
  const personFixture = VISUAL_PERSON_FIXTURES[person];

  return (
    <div
      className="relative product-card rounded-(--mk-radius-lg) p-[8%]"
      data-accent-target="customer-record"
      data-detail-density={DETAIL_DENSITY[placement]}
    >
      <div className="flex items-start gap-[7%]">
        <PersonAvatar fluid className="size-[22%]" person={person} size={52} />

        <div className="min-w-0 flex-1 pt-[2%]">
          {label && placement !== "narrow" ? <p className="mk-caption">{label}</p> : null}

          <p
            className={cn(
              "break-words text-sm leading-tight font-medium sm:text-base",
              placement !== "narrow" && "mt-[5%]",
            )}
          >
            {personFixture.name}
          </p>
        </div>
      </div>

      <div className="mt-[10%] flex items-center gap-[6%] rounded-lg bg-foreground/[0.03] p-[5%]">
        <span className="grid size-8 shrink-0 place-items-center rounded-full border border-border bg-card">
          <ProviderMark provider={provider} size={19} />
        </span>

        <div className="min-w-0 flex-1">
          <div className="h-2 w-[74%] rounded-full bg-placeholder" />

          {placement === "wide" ? <div className="mt-[6%] h-2 w-[42%] rounded-full bg-muted" /> : null}
        </div>
      </div>
    </div>
  );
}

function ConvergeVisual({ brief, placement }: Pick<GoldenStoryVisualProps, "brief" | "placement">) {
  const person = brief.focalSubject.fixtures?.person;
  const activeSource = brief.supportingSubjects.find((subject) => subject.fixtures?.person);
  const provider = activeSource?.fixtures?.provider;
  if (!person || !provider) throw new Error("Converge requires a fixture-backed active source and matching record");

  return (
    <>
      <AmbientField placement={placement} />

      <ConvergeSupports placement={placement} subjects={brief.supportingSubjects} />

      <FocalPlane className="" style={normalizedBoxStyle(GOLDEN_LAYOUT.converge[placement].focal)}>
        <RecordAnchor label={brief.focalLabel?.text} person={person} placement={placement} provider={provider} />
      </FocalPlane>
    </>
  );
}

function AgentCue({
  placement,
  provider,
  subjectId,
}: {
  placement: VisualPlacement;
  provider: VisualAgentProviderFixtureId;
  subjectId: string;
}) {
  const cue = GOLDEN_LAYOUT.handoff[placement].cue;

  return (
    <NativeAgentProviderIdentity
      className={cn(
        "absolute z-10 rounded-full border border-border bg-card px-2 py-1.5 text-[9px] text-foreground shadow-sm",
      )}
      iconSize={placement === "wide" ? 18 : 16}
      provider={provider}
      style={normalizedCenterStyle(cue)}
      visualSubject={subjectId}
    />
  );
}

function DraftArtifact({
  label,
  person,
  placement,
  provider,
}: {
  label?: string;
  person: VisualPersonFixtureId;
  placement: VisualPlacement;
  provider: VisualProviderFixtureId;
}) {
  const messageLineWidths = placement === "wide" ? ["w-[92%]", "w-[78%]", "w-[56%]"] : ["w-[92%]"];

  return (
    <div
      className={cn("product-card rounded-(--mk-radius-lg) p-[7%]", placement === "narrow" && "pb-[25%]")}
      data-detail-density={DETAIL_DENSITY[placement]}
    >
      <div className="border-b border-border pb-[5%]">
        <div className="flex items-center justify-between gap-2">
          {label ? (
            <span className="rounded-md bg-foreground/5 px-2 py-1 text-[10px] font-medium text-foreground/80">
              {label}
            </span>
          ) : null}

          <span className="grid size-8 shrink-0 place-items-center rounded-full border border-border bg-background">
            <ProviderMark provider={provider} size={19} />
          </span>
        </div>

        <PersonIdentity className="mt-[5%] min-w-0" person={person} size={24} />
      </div>

      {placement !== "narrow" ? (
        <div className="py-[7%]">
          {messageLineWidths.map((width, index) => (
            <div key={width} className={cn("h-1.5 rounded-full bg-placeholder", index > 0 && "mt-[5%]", width)} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function HumanAction({
  label,
  person,
  placement,
}: {
  label?: string;
  person: VisualPersonFixtureId;
  placement: VisualPlacement;
}) {
  return (
    <div
      className={cn(
        "product-card absolute z-10 flex items-center gap-2 rounded-xl p-1.5",
        "bottom-[4%]",
        "right-[18%]",
      )}
      data-detail-density={DETAIL_DENSITY[placement]}
      data-overlap-object="true"
    >
      <PersonIdentity className="max-w-28" person={person} size={28} />

      <span className="flex items-center gap-1.5 rounded-lg bg-foreground px-2.5 py-2 text-xs font-medium text-background">
        <span>{label}</span>

        <Send aria-hidden="true" className="size-3.5" />
      </span>
    </div>
  );
}

function HandoffVisual({ brief, placement }: Pick<GoldenStoryVisualProps, "brief" | "placement">) {
  const layout = GOLDEN_LAYOUT.handoff[placement];
  const sendLabel = brief.semanticLabels[0]?.text;
  const person = brief.focalSubject.fixtures?.person;
  const provider = brief.focalSubject.fixtures?.provider;
  const agent = brief.supportingSubjects.find((subject) => subject.form === "agent-cue");
  const human = brief.supportingSubjects.find((subject) => subject.form === "human-action")?.fixtures?.person;
  if (!person || !provider || !agent || !human)
    throw new Error("Handoff requires fixture-backed draft, agent provider, and human identities");

  return (
    <>
      <AmbientField placement={placement} />

      <DepthPlane className="absolute inset-0" depth={2}>
        <ConnectorLayer connectors={[layout.connector]} subjectPrefix="handoff-connector" />

        <AgentCue placement={placement} provider={agent.agentProvider} subjectId={agent.id} />
      </DepthPlane>

      <FocalPlane className="" style={normalizedBoxStyle(layout.focal)}>
        <div className="relative">
          <DraftArtifact label={brief.focalLabel?.text} person={person} placement={placement} provider={provider} />

          <HumanAction label={sendLabel} person={human} placement={placement} />
        </div>
      </FocalPlane>
    </>
  );
}

function recordFixtures(subject: GoldenVisualBrief["supportingSubjects"][number]) {
  const { record, status } = subject.fixtures ?? {};
  if (!record || !status) throw new Error(`${subject.id} needs a record and Status fixture`);
  return { record, status };
}

function QuietRecordCard({
  locale,
  placement,
  showFixture,
  subject,
}: {
  locale: ContentLocale;
  placement: VisualPlacement;
  showFixture: boolean;
  subject: GoldenVisualBrief["supportingSubjects"][number];
}) {
  const fixtures = subject.fixtures;
  if (!showFixture || !fixtures?.record || !fixtures.status) {
    return (
      <div
        className="rounded-(--mk-radius-lg) border border-border bg-card/65 p-3"
        data-detail-density={DETAIL_DENSITY[placement]}
        data-visual-subject={subject.id}
      >
        <div className="h-1.5 w-2/5 rounded-full bg-placeholder" />

        <div className="mt-2 h-1.5 w-4/5 rounded-full bg-muted" />
      </div>
    );
  }

  const { record, status } = recordFixtures(subject);
  const recordName = VISUAL_RECORD_FIXTURES[record].localizedName[assetLocaleFor(locale)];

  return (
    <div
      aria-label={`${recordName}, ${nativeStatusLabel(status, locale)}`}
      className="flex flex-col items-start gap-2 rounded-xl border border-border bg-card/75 p-2.5"
      data-detail-density={DETAIL_DENSITY[placement]}
      data-native-record={record}
      data-visual-subject={subject.id}
    >
      <span className="text-[9px] leading-snug font-medium text-foreground/75">{recordName}</span>

      <NativeStatusBadge className="opacity-80" locale={locale} status={status} />
    </div>
  );
}

function ContextPlane({
  locale,
  placement,
  subjects,
}: {
  locale: ContentLocale;
  placement: VisualPlacement;
  subjects: GoldenVisualBrief["supportingSubjects"];
}) {
  const positions =
    placement === "wide"
      ? ["left-[8%] top-[18%] w-[31%]", "left-[13%] bottom-[16%] w-[29%]", "left-[34%] top-[7%] w-[25%]"]
      : ["left-[7%] top-[8%] w-[58%]", "right-[7%] top-[31%] w-[54%]", "left-[10%] top-[51%] w-[48%]"];

  return (
    <DepthPlane className="absolute inset-0" depth={2}>
      {subjects.map((subject, index) => (
        <div key={subject.id} className={cn("absolute", positions[index])}>
          <QuietRecordCard
            locale={locale}
            placement={placement}
            showFixture={placement === "wide" || (placement === "split" && index === 0)}
            subject={subject}
          />
        </div>
      ))}
    </DepthPlane>
  );
}

function SignalArtifact({
  label,
  locale,
  placement,
  record,
  status,
}: {
  label?: string;
  locale: ContentLocale;
  placement: VisualPlacement;
  record?: VisualRecordFixtureId;
  status?: VisualStatusFixtureId;
}) {
  const recordName = record ? VISUAL_RECORD_FIXTURES[record].localizedName[assetLocaleFor(locale)] : undefined;

  return (
    <div
      className="relative product-card rounded-(--mk-radius-lg) p-[8%]"
      data-detail-density={DETAIL_DENSITY[placement]}
      data-native-record={record}
    >
      <div className="flex items-center justify-between gap-4">
        {label ? <p className="mk-caption">{label}</p> : null}

        {status ? (
          <NativeStatusBadge locale={locale} status={status} />
        ) : (
          <span className="size-2 rounded-full bg-foreground" />
        )}
      </div>

      {recordName ? (
        <p className="mt-[9%] break-words text-sm leading-snug font-medium sm:text-base">{recordName}</p>
      ) : (
        <div className="mt-[10%] space-y-[7%] py-[4%]">
          <div className="h-2 w-[88%] rounded-full bg-placeholder" />

          <div className="h-2 w-[62%] rounded-full bg-muted" />
        </div>
      )}
    </div>
  );
}

function InspectorCue({
  label,
  person,
  placement,
}: {
  label: string;
  person: VisualPersonFixtureId;
  placement: VisualPlacement;
}) {
  if (placement === "narrow") return null;

  return (
    <div
      className="mb-2 ml-auto flex w-fit max-w-full items-center gap-2 rounded-xl border border-border bg-card/90 p-1.5 shadow-sm"
      data-detail-density={DETAIL_DENSITY[placement]}
      data-inspector-cue="true"
    >
      {placement === "wide" ? (
        <span className="pl-1 text-[9px] leading-none font-medium tracking-wide text-muted-foreground uppercase">
          {label}
        </span>
      ) : null}

      <PersonIdentity person={person} size={26} />
    </div>
  );
}

function FocusVisual({ brief, placement }: Pick<GoldenStoryVisualProps, "brief" | "placement">) {
  const { person, record, status } = brief.focalSubject.fixtures ?? {};
  const inspectorLabel = brief.semanticLabels[0]?.text;
  if (person && !inspectorLabel) throw new Error("Focus person fixtures require a localized inspector label");

  return (
    <>
      <AmbientField placement={placement} />

      <ContextPlane
        locale={contentLocaleOrDefault(brief.locale)}
        placement={placement}
        subjects={brief.supportingSubjects}
      />

      <FocalPlane className={FOCUS_FOCAL_POSITION[placement]}>
        <div className="relative">
          {person && inspectorLabel ? (
            <InspectorCue label={inspectorLabel} person={person} placement={placement} />
          ) : null}

          <SignalArtifact
            label={brief.focalLabel?.text}
            locale={contentLocaleOrDefault(brief.locale)}
            placement={placement}
            record={record}
            status={status}
          />
        </div>
      </FocalPlane>
    </>
  );
}

export function GoldenStoryVisual({ brief, placement, theme }: GoldenStoryVisualProps) {
  const validated = validateGoldenVisualBrief(brief);

  if (!validated.placements.includes(placement))
    throw new Error(`${validated.id} does not request the ${placement} placement`);

  return (
    <VisualArtboard
      aria-label={validated.takeaway}
      className={cn(ARTBOARD_ASPECT[placement], theme === "dark" ? "dark" : "light")}
      data-detail-density={DETAIL_DENSITY[placement]}
      data-golden-placement={placement}
      data-story-pathway={validated.pathway}
      data-story-theme={theme}
      data-story-visual={validated.id}
    >
      <div
        aria-hidden
        className="absolute inset-0 opacity-35 [background-image:linear-gradient(to_right,var(--border)_1px,transparent_1px),linear-gradient(to_bottom,var(--border)_1px,transparent_1px)] [background-size:56px_56px] [mask-image:radial-gradient(ellipse_76%_72%_at_50%_50%,black,transparent_86%)]"
      />

      {validated.pathway === "converge" ? <ConvergeVisual brief={validated} placement={placement} /> : null}

      {validated.pathway === "handoff" ? <HandoffVisual brief={validated} placement={placement} /> : null}

      {validated.pathway === "focus" ? <FocusVisual brief={validated} placement={placement} /> : null}
    </VisualArtboard>
  );
}
