import {
  SOLUTION_CAPTURE_BUDGET_BYTES,
  SOLUTION_CAPTURE_THEMES,
  type SolutionCaptureAsset,
  type SolutionCaptureFileFacts,
  type SolutionCaptureTheme,
} from "./solution-captures";
import {
  HOMEPAGE_SOLUTION_IDS,
  SOLUTION_CATALOG,
  SOLUTION_EXTRA_TAB_PATHS,
  type SolutionCatalogEntry,
  type SolutionDataLocale,
  type SolutionExtraTabId,
  type SolutionId,
  type SolutionStageTabId,
  solutionDataLocaleForUiLocale,
  solutionDataLocales,
} from "./solution-catalog";

export const SOLUTION_STAGE_SIZES = {
  desktop: {
    image: { height: 1000, width: 1600 },
    keySuffix: "",
    name: "stage",
    publicDir: "/captures/solutions/stage",
    viewport: { deviceScaleFactor: 2, height: 900, width: 1440 },
  },
  phone: {
    image: { height: 960, width: 585 },
    keySuffix: ":phone",
    name: "phone stage",
    publicDir: "/captures/solutions/stage/phone",
    viewport: { deviceScaleFactor: 2, height: 640, width: 390 },
  },
} as const;

type SolutionStageSize = keyof typeof SOLUTION_STAGE_SIZES;

export const SOLUTION_STAGE_MAIN_CAPTURE_TAB: SolutionStageTabId = "dashboard";

const PICTURED_EXTRA_TABS: readonly SolutionExtraTabId[] = ["knowledge", "automations"];

export type SolutionStageRoutes = Partial<
  Record<SolutionId, Partial<Record<SolutionStageTabId, Record<SolutionDataLocale, string>>>>
>;

export type SolutionStageCaptureEntry = SolutionCaptureAsset & {
  key: string;
  route: string;
  sha256: string;
};

export type SolutionStageCaptures = {
  capturedOn: string | null;
  entries: readonly SolutionStageCaptureEntry[];
  environment: string | null;
  routes: SolutionStageRoutes;
  sourceRevision: string | null;
};

export type SolutionStagePhoneCaptures = Omit<SolutionStageCaptures, "routes">;

export type SolutionStagePlanItem = {
  key: string;
  locale: SolutionDataLocale;
  route: string;
  solution: SolutionCatalogEntry;
  src: string;
  tab: SolutionStageTabId;
  theme: SolutionCaptureTheme;
};

export type SolutionStagePoster = Record<SolutionCaptureTheme, SolutionCaptureAsset>;

function solutionStageCaptureKey(
  size: SolutionStageSize,
  solution: SolutionId,
  tab: SolutionStageTabId,
  locale: string,
  theme: SolutionCaptureTheme,
): string {
  return `${solution}:${tab}:${locale}:${theme}${SOLUTION_STAGE_SIZES[size].keySuffix}`;
}

export function solutionStageCaptureSrc(
  size: SolutionStageSize,
  solution: SolutionId,
  tab: SolutionStageTabId,
  locale: string,
  theme: SolutionCaptureTheme,
): string {
  return `${SOLUTION_STAGE_SIZES[size].publicDir}/${theme}/${solution}-${tab}-${locale}.webp`;
}

function isExtraTab(tab: SolutionStageTabId): tab is SolutionExtraTabId {
  return tab in SOLUTION_EXTRA_TAB_PATHS;
}

function solutionStageWorkspacePath(
  routes: SolutionStageRoutes,
  solution: SolutionId,
  tab: SolutionStageTabId,
  uiLocale: string,
): string | undefined {
  if (isExtraTab(tab)) return SOLUTION_EXTRA_TAB_PATHS[tab];
  return routes[solution]?.[tab]?.[solutionDataLocaleForUiLocale(uiLocale)];
}

export function solutionStageRoute(
  routes: SolutionStageRoutes,
  solution: SolutionCatalogEntry,
  tab: SolutionStageTabId,
  uiLocale: string,
): string | undefined {
  const path = solutionStageWorkspacePath(routes, solution.id, tab, uiLocale);
  if (path === undefined) return undefined;
  return `/${uiLocale}/w/${solution.workspaces[solutionDataLocaleForUiLocale(uiLocale)].slug}${path}`;
}

function picturedTabs(size: SolutionStageSize, solution: SolutionCatalogEntry): SolutionStageTabId[] {
  const tabs = solution.stage.map((tab) => tab.id);
  if (size === "phone") return tabs;
  const ownTabs = tabs.filter((id) => id !== SOLUTION_STAGE_MAIN_CAPTURE_TAB);
  return HOMEPAGE_SOLUTION_IDS.includes(solution.id) ? [...ownTabs, ...PICTURED_EXTRA_TABS] : ownTabs;
}

export function solutionStagePlan(
  size: SolutionStageSize,
  routes: SolutionStageRoutes,
  catalog: readonly SolutionCatalogEntry[] = SOLUTION_CATALOG,
): SolutionStagePlanItem[] {
  return catalog.flatMap((solution) =>
    picturedTabs(size, solution).flatMap((tab) =>
      solutionDataLocales(solution).flatMap((locale) =>
        SOLUTION_CAPTURE_THEMES.map(
          (theme): SolutionStagePlanItem => ({
            key: solutionStageCaptureKey(size, solution.id, tab, locale, theme),
            locale,
            route: solutionStageRoute(routes, solution, tab, locale) ?? "",
            solution,
            src: solutionStageCaptureSrc(size, solution.id, tab, locale, theme),
            tab,
            theme,
          }),
        ),
      ),
    ),
  );
}

export function solutionStagePoster(
  size: SolutionStageSize,
  captures: Pick<SolutionStageCaptures, "entries">,
  solution: SolutionId,
  tab: SolutionStageTabId,
  locale: string,
): SolutionStagePoster | null {
  const find = (theme: SolutionCaptureTheme) =>
    captures.entries.find(
      (entry) =>
        entry.key === solutionStageCaptureKey(size, solution, tab, solutionDataLocaleForUiLocale(locale), theme),
    );
  const light = find("light");
  const dark = find("dark");
  if (!light || !dark) return null;
  const asset = ({ bytes, height, src, width }: SolutionStageCaptureEntry) => ({ bytes, height, src, width });
  return { dark: asset(dark), light: asset(light) };
}

export type SolutionStageCheckOptions = {
  baseBytes: number;
  budgetBytes?: number;
  catalog?: readonly SolutionCatalogEntry[];
  readFile: (publicSrc: string) => SolutionCaptureFileFacts | null;
  requireAll: boolean;
};

export type SolutionStageCheckResult = {
  missing: string[];
  problems: string[];
  totalBytes: number;
};

export function checkSolutionStageCaptures(
  size: SolutionStageSize,
  captures: Pick<SolutionStageCaptures, "entries">,
  routes: SolutionStageRoutes,
  options: SolutionStageCheckOptions,
): SolutionStageCheckResult {
  const { image, name } = SOLUTION_STAGE_SIZES[size];
  const plan = new Map(solutionStagePlan(size, routes, options.catalog).map((item) => [item.key, item]));
  const problems: string[] = [];
  const seen = new Set<string>();
  let totalBytes = 0;

  for (const item of plan.values()) if (!item.route) problems.push(`${item.key}: no resolved route`);

  for (const entry of captures.entries) {
    const item = plan.get(entry.key);
    if (!item) {
      problems.push(`${entry.key}: not a published stage tab`);
      continue;
    }
    if (seen.has(entry.key)) problems.push(`${entry.key}: listed twice`);
    seen.add(entry.key);
    if (entry.src !== item.src) problems.push(`${entry.key}: captured file must live at ${item.src}`);
    if (entry.route !== item.route) problems.push(`${entry.key}: captured ${entry.route}, expected ${item.route}`);
    if (entry.width !== image.width || entry.height !== image.height)
      problems.push(`${entry.key}: ${entry.width}x${entry.height}, expected the ${name} image size`);

    const facts = options.readFile(entry.src);
    if (!facts) {
      problems.push(`${entry.key}: missing file ${entry.src}`);
      continue;
    }
    if (facts.bytes !== entry.bytes)
      problems.push(`${entry.key}: ${entry.src} is ${facts.bytes} bytes, listed ${entry.bytes}`);
    if (facts.sha256 !== entry.sha256) problems.push(`${entry.key}: ${entry.src} sha256 differs from the listing`);
    totalBytes += facts.bytes;
  }

  const missing = [...plan.keys()].filter((key) => !seen.has(key));
  if (options.requireAll) for (const key of missing) problems.push(`${key}: missing ${name} capture`);

  const budget = options.budgetBytes ?? SOLUTION_CAPTURE_BUDGET_BYTES;
  if (options.baseBytes + totalBytes > budget) {
    problems.push(
      `solution captures use ${options.baseBytes + totalBytes} bytes with the ${name}, over the ${budget}-byte budget`,
    );
  }

  return { missing, problems, totalBytes };
}
