import { describe, expect, it } from "vitest";

import { valuesBesideTheSteps } from "../design-steps";
import { problemsOf } from "../finding";

const found = (classes: string) => valuesBesideTheSteps("probe.tsx", `const look = "${classes}";`);
const said = (classes: string) => problemsOf(found(classes)).map((problem) => problem.replace("probe.tsx:1: ", ""));

describe("a value beside the steps of the design", () => {
  it("is named with its file and line, wherever a file writes classes", () => {
    const text = [
      'const card = <div className={cn("p-4", open && "h-[22px]")} />;',
      "const bar = `gap-2 ${wide} w-[0.6875rem] ${tall}`;",
    ];
    expect(problemsOf(valuesBesideTheSteps("probe.tsx", text.join("\n")))).toEqual([
      "probe.tsx:1: h-[22px] is the step h-5.5",
      "probe.tsx:2: w-[0.6875rem] is the step w-2.75",
    ]);
  });

  it.each([
    ["mb-[24px]", "mb-6"],
    ["-mt-[3px]", "-mt-0.75"],
    ["left-[-3px]", "-left-0.75"],
    ["max-w-[20rem]", "max-w-80"],
    ["leading-[18px]", "leading-4.5"],
    ["translate-x-[1px]", "translate-x-px"],
    ["md:data-[size=sm]:size-[18px]!", "size-4.5"],
    ["[&_svg:not([class*='size-'])]:size-[14px]", "size-3.5"],
  ])("is a size that has a step: %s", (written, step) => {
    expect(found(written).map(({ kind }) => kind)).toEqual(["size"]);
    expect(said(written)[0]).toMatch(new RegExp(` is the step ${step}$`));
  });

  it.each([
    ["h-[23.5px]", "size", "is no step of the scale"],
    ["text-[11px]", "size", "is a size without a name"],
    ["text-[0.8125rem]/[1.2]", "size", "is a size without a name"],
    ["tracking-[1px]", "size", "is a size without a name"],
    ["rounded-[3px]", "corner", "is no corner of the scale"],
    ["rounded-tl-[1.6rem]", "corner", "is no corner of the scale"],
    ["shadow-[0_2px_8px_rgb(0_0_0/0.08)]", "shadow", "is a shadow of its own"],
    ["dark:inset-shadow-[0_1px_var(--border)]", "shadow", "is a shadow of its own"],
    ["hover:bg-muted/40", "wash", "thins a colour that has its strength, take bg-hover under the pointer"],
    ["bg-accent/[0.35]", "wash", "thins a colour that has its strength, take bg-hover under the pointer"],
    ["placeholder:text-muted-foreground/60", "wash", "thins a colour that has its strength, take text-foreground"],
  ])("is %s, a %s of its own", (written, kind, problem) => {
    expect(found(written).map((step) => step.kind)).toEqual([kind]);
    expect(said(written)[0]).toContain(problem);
  });

  it.each([
    ["steps and names", "h-5.5 text-sm rounded-md shadow-xs bg-muted text-muted-foreground"],
    ["shares of the room", "w-[31%] max-h-[70dvh] top-[1.25em] grid-cols-[1fr_20rem]"],
    ["calculations and properties", "w-[calc(100%-2rem)] max-w-[min(20rem,100%)] pb-[var(--safe-bottom)]"],
    ["a corner and a shadow from elsewhere", "rounded-[inherit] shadow-[var(--mk-shadow-md)] text-[length:inherit]"],
    ["a colour that may be thinned", "bg-destructive/8 border-border/50 ring-ring/50"],
    ["a value that is only asked for", "data-[state=open]:h-4 has-[[data-x='h-[2px]']]:p-2"],
  ])("is not seen in %s", (_what, classes) => {
    expect(said(classes)).toEqual([]);
  });
});
