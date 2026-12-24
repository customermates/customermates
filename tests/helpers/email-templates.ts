import type { ComponentType } from "react";

import { readdirSync } from "node:fs";
import { join } from "node:path";

import { render } from "@react-email/render";
import { createElement } from "react";

import { REPO_ROOT } from "@/tests/conventions/walk";

type EmailTemplate = ComponentType<Record<string, unknown>> & { PreviewProps?: Record<string, unknown> };

export const LINE_BY_STYLE_ALONE = /<(?:a|b|em|span|strong)\b[^>]*\bdisplay:\s*block/u;

export function templateFiles(directories: readonly string[]): string[] {
  return directories.flatMap((directory) =>
    readdirSync(join(REPO_ROOT, directory))
      .filter((name) => name.endsWith(".tsx"))
      .map((name) => `${directory}/${name}`)
      .sort(),
  );
}

export async function renderPreview(file: string): Promise<string> {
  const { default: Template } = (await import(join(REPO_ROOT, file))) as { default: EmailTemplate };
  if (!Template.PreviewProps) throw new Error(`${file} has no PreviewProps, its preview would stay empty`);
  return render(createElement(Template, Template.PreviewProps));
}
