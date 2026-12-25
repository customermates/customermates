import ts from "typescript";

import { parseSource, readSourceText } from "../walk";
import { type Finding, lineOf } from "./finding";

export type DesignStep = Finding & { kind: "size" | "corner" | "shadow" | "wash" };

/** The parts of `dark:data-[size=sm]:h-[22px]!`: a colon inside brackets separates nothing. */
const PARTS = /(?:\[[^\]]*\]|\([^)]*\)|[^:[(])+/g;

const LENGTH = String.raw`\[(?:length:)?(-?\d*\.?\d+)(px|rem)\]`;
const SPACED =
  "leading|indent|basis|size|[hw]|m(?:in|ax)-[hw]|[mp][trblxyse]?|gap(?:-[xy])?|space-[xy]|inset(?:-[xy])?|" +
  "top|right|bottom|left|start|end|translate(?:-[xy])?|scroll-[mp][trblxyse]?";
const SPACED_LENGTH = new RegExp(`^(-?)(${SPACED})-${LENGTH}$`);
const TEXT_LENGTH = new RegExp(`^(?:text|tracking)-${LENGTH}`);
const CORNER = new RegExp(`^rounded(?:-[a-z]+)?-${LENGTH}$`);
const SHADOW = /^(?:drop-|inset-)?shadow-\[(?!var\()/;
const WASH = /^(?:bg-(?:accent|hover|muted|placeholder|selected)|text-(?:foreground|muted-foreground))\//;
const GROUNDS = "bg-hover under the pointer, bg-selected for what is chosen and bg-muted for a ground that steps back";
const TEXTS = "text-foreground, or text-muted-foreground for what matters less";

const PIXELS_OF_A_STEP = 4;
const PIXELS_OF_A_REM = 16;

/** Spacing knows every quarter of a step, which is every whole pixel. */
function spacingStep(utility: string): string | undefined {
  const match = SPACED_LENGTH.exec(utility);
  if (!match) return undefined;
  const [, minus, name, amount, unit] = match;
  const pixels = Number(amount) * (unit === "rem" ? PIXELS_OF_A_REM : 1) * (minus ? -1 : 1);
  if (!Number.isInteger(pixels)) return undefined;
  const step = Math.abs(pixels) === 1 ? "px" : Math.abs(pixels) / PIXELS_OF_A_STEP;
  return `${pixels < 0 ? "-" : ""}${name}-${step}`;
}

function stepProblem(utility: string): Pick<DesignStep, "kind" | "problem"> | undefined {
  const step = spacingStep(utility);
  if (step) return { kind: "size", problem: `${utility} is the step ${step}` };
  if (SPACED_LENGTH.test(utility)) return { kind: "size", problem: `${utility} is no step of the scale` };
  if (TEXT_LENGTH.test(utility)) return { kind: "size", problem: `${utility} is a size without a name` };
  if (CORNER.test(utility)) return { kind: "corner", problem: `${utility} is no corner of the scale` };
  if (SHADOW.test(utility)) return { kind: "shadow", problem: `${utility} is a shadow of its own` };
  if (WASH.test(utility)) {
    const instead = utility.startsWith("bg-") ? GROUNDS : TEXTS;
    return { kind: "wash", problem: `${utility} thins a colour that has its strength, take ${instead}` };
  }
  return undefined;
}

const utilityOf = (className: string) => (className.match(PARTS)?.at(-1) ?? "").replace(/^!|!$/g, "");

/**
 * The classes of a file that give a size, a corner, a shadow or a wash as a value of their own instead of a step of the
 * scale or a token. Shares of the room, calculations and properties of the style sheet are no such values.
 */
export function valuesBesideTheSteps(file: string, text = readSourceText(file)): DesignStep[] {
  if (!/-\[|\w\/[\d[]/.test(text)) return [];
  const source = parseSource(file, text);
  const found: DesignStep[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node))
      for (const className of node.text.split(/\s+/)) {
        const step = stepProblem(utilityOf(className));
        if (step) found.push({ ...step, place: file, problem: `${file}:${lineOf(source, node)}: ${step.problem}` });
      }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}
