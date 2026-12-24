import type { SolutionStagePictures } from "@/components/marketing/solution-stage-image";
import type { HomepageStageTab } from "@/core/fumadocs/schemas/homepage";
import type { SolutionStageTabId } from "@/core/solutions/solution-catalog";
import type { HomepageStageArea } from "./homepage-stage-areas";

export type SolutionStageTab = {
  alt: string;
  area?: HomepageStageArea;
  caption: string;
  demoPath: string;
  hasOwnPoster: boolean;
  icon: SolutionStageTabId;
  id: string;
  kind: "solution";
  label: string;
  phonePoster?: SolutionStagePictures;
  poster: SolutionStagePictures;
};

export type ProductStageTab = HomepageStageTab | SolutionStageTab;

export function isSolutionStageTab(tab: ProductStageTab): tab is SolutionStageTab {
  return "kind" in tab && tab.kind === "solution";
}
