import { GridReadout } from "./style-readout";

import { MarketingSection } from "@/components/marketing/marketing-section";

const BREAKPOINTS = [
  { gap: "0.5rem", gutter: "1.25rem", min: "0", name: "base", nav: "drawer" },
  {
    gap: "1rem",
    gutter: "2rem",
    min: "40rem · 640px",
    name: "sm",
    nav: "drawer",
  },
  {
    gap: "1rem",
    gutter: "2rem",
    min: "48rem · 768px",
    name: "md",
    nav: "drawer",
  },
  {
    gap: "1rem",
    gutter: "2rem",
    min: "56rem · 896px",
    name: "nav",
    nav: "bar",
  },
  {
    gap: "1.5rem",
    gutter: "2rem",
    min: "64rem · 1024px",
    name: "lg",
    nav: "bar",
  },
];

const TYPE_LADDER = [
  { at1440: "72px", at375: "40px", at768: "54px", role: ".mk-hero" },
  { at1440: "48px", at375: "32px", at768: "38.6px", role: ".mk-display" },
  { at1440: "34px", at375: "24px", at768: "27.7px", role: ".mk-heading" },
  { at1440: "22px", at375: "19px", at768: "20.3px", role: ".mk-title" },
  { at1440: "19px", at375: "17px", at768: "17.9px", role: ".mk-lede" },
];

const COLLAPSE = [
  { at: "md · 768px", pattern: "S-01 Feature pair", rule: "1 → 2" },
  {
    at: "sm · 640px, then lg · 1024px",
    pattern: "S-02 Capability grid",
    rule: "1 → 2 → 4",
  },
  {
    at: "lg · 1024px",
    pattern: "S-03 / S-04 Split",
    rule: "12 → 5 + 5, media placed by row-start",
  },
  {
    at: "lg · 1024px",
    pattern: "S-05 Proof rail",
    rule: "2 → 5; fifth spans the narrow row",
  },
  { at: "md · 768px", pattern: "S-06 Two-column verdict", rule: "1 → 2" },
  {
    at: "never",
    pattern: "S-08 Numbered sequence",
    rule: "one vertical rail at every width",
  },
  {
    at: "never",
    pattern: "S-09 Pull quote",
    rule: "one column at every width",
  },
  {
    at: "never",
    pattern: "S-07 Channel strip",
    rule: "wraps, centred at every width",
  },
  {
    at: "never",
    pattern: "S-10 Product proof",
    rule: "full container width at every width",
  },
  {
    at: "never",
    pattern: "S-11 Closing panel",
    rule: "stacked at every width",
  },
];

export function ResponsiveContract() {
  return (
    <>
      <MarketingSection
        description="Text beside a picture stands on twelve columns: the gap between them grows with the window, their number stays. Cards of equal weight need no spans: they stand in two, three or four columns with one gap of 1rem."
        title="The grid"
      >
        <div>
          <GridReadout />
        </div>

        <p className="mk-caption mx-auto mt-8 max-w-3xl text-center">
          Resize the window and the four figures above change. They are read off the live grid, not written down.
        </p>
      </MarketingSection>

      <MarketingSection
        description="Five boundaries, and nothing else. A layout that needs a sixth is the wrong layout."
        title="What changes, and where"
      >
        <div className="mk-card overflow-x-auto">
          <table className="w-full min-w-[42rem] border-collapse text-sm">
            <thead>
              <tr className="border-b border-border">
                <th className="mk-eyebrow px-5 py-3.5 text-left">variant</th>

                <th className="mk-eyebrow px-5 py-3.5 text-left">from</th>

                <th className="mk-eyebrow px-5 py-3.5 text-left">page gutter</th>

                <th className="mk-eyebrow px-5 py-3.5 text-left">column gap</th>

                <th className="mk-eyebrow px-5 py-3.5 text-left">navigation</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-border">
              {BREAKPOINTS.map((row) => (
                <tr key={row.name}>
                  <td className="px-5 py-3.5 font-mono">{row.name}</td>

                  <td className="px-5 py-3.5 font-mono text-muted-foreground">{row.min}</td>

                  <td className="px-5 py-3.5 font-mono text-muted-foreground">{row.gutter}</td>

                  <td className="px-5 py-3.5 font-mono text-muted-foreground">{row.gap}</td>

                  <td className="px-5 py-3.5 text-muted-foreground">{row.nav}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="mk-caption mx-auto mt-8 max-w-3xl text-center">
          The last column is the chapter bar of this guide. The navigation of the website holds more: it is a drawer
          below 80rem and a bar from there on.
        </p>
      </MarketingSection>

      <MarketingSection
        description="Five sizes grow with the window. Each is a straight line between a smallest and a largest size, so a heading grows on tablets too instead of jumping at a breakpoint."
        title="The type ladder across widths"
      >
        <div className="mk-card overflow-x-auto">
          <table className="w-full min-w-[36rem] border-collapse text-sm">
            <thead>
              <tr className="border-b border-border">
                <th className="mk-eyebrow px-5 py-3.5 text-left">role</th>

                <th className="mk-eyebrow px-5 py-3.5 text-left">375</th>

                <th className="mk-eyebrow px-5 py-3.5 text-left">768</th>

                <th className="mk-eyebrow px-5 py-3.5 text-left">1440</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-border">
              {TYPE_LADDER.map((row) => (
                <tr key={row.role}>
                  <td className="px-5 py-3.5 font-mono">{row.role}</td>

                  <td className="px-5 py-3.5 font-mono text-muted-foreground">{row.at375}</td>

                  <td className="px-5 py-3.5 font-mono text-muted-foreground">{row.at768}</td>

                  <td className="px-5 py-3.5 font-mono text-muted-foreground">{row.at1440}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="mk-caption mx-auto mt-8 max-w-3xl text-center">
          Three sizes stay the same at every width: .mk-body 15px, .mk-eyebrow 14px and .mk-caption 13px. In the hero of
          a landing page .mk-hero steps down to 32px on a phone, so that the main button stays on the first screen.
          Below 360px, and on a screen lower than 480px such as a phone held sideways, it does so on every page.
        </p>
      </MarketingSection>

      <MarketingSection
        description="Every pattern collapses at a stated width. A pattern with no entry here has not been checked, which is the same as being broken."
        title="Where each pattern collapses"
      >
        <div className="mk-card overflow-hidden">
          <ul className="divide-y divide-border">
            {COLLAPSE.map((row) => (
              <li key={row.pattern} className="flex flex-col gap-1 px-5 py-4 md:flex-row md:items-baseline md:gap-6">
                <span className="w-64 shrink-0 text-sm font-medium">{row.pattern}</span>

                <code className="mk-caption w-64 shrink-0 font-mono">{row.rule}</code>

                <span className="mk-caption">at {row.at}</span>
              </li>
            ))}
          </ul>
        </div>
      </MarketingSection>
    </>
  );
}
