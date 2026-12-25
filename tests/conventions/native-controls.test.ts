import { describe, expect, it } from "vitest";

import { openPlaces, outsideExceptions } from "./open-places";
import { nativeControls } from "./rules/native-controls";
import { UI_DIRECTORIES } from "./scan-directories";
import { REPO_SCAN_TIMEOUT_MS, isTestPath, repoFiles } from "./walk";

const BASE_COMPONENTS = "components/ui/";

const CLICK_AREA_EXCEPTIONS: Readonly<Record<string, string>> = {
  "app/[locale]/(protected)/w/[workspace]/dashboard/components/widget-card.tsx":
    "the keyboard opens the whole widget here, the pointer clicks through it on what the widget shows",
  "app/[locale]/(protected)/w/[workspace]/inbox/components/lazy-media.tsx":
    "the whole frame of a picture that did not load asks for it again",
  "app/[locale]/(protected)/w/[workspace]/records/[typeId]/components/record-file-input.tsx":
    "the name of a file opens it from every point of its row",
  "app/[locale]/(public)/p/[token]/public-dashboard-view.tsx":
    "the keyboard opens the whole widget here, the pointer clicks through it on what the widget shows",
  "components/data-view/data-phone-rows.tsx": "the whole row opens its record, the controls of the row lie above",
  "components/marketing/homepage-viewport-video.tsx": "the whole picture starts the film",
  "components/marketing/live-demo-link.tsx": "the whole picture of the app starts the demo in its place",
};

const HANDLE_EXCEPTIONS: Readonly<Record<string, string>> = {
  "components/data-view/column-resize-handle.tsx": "the edge of a column, dragged to a new width",
  "components/shared/drag-handle.tsx": "the one handle that moves an entry of a list",
};

const controls = (kind: ReturnType<typeof nativeControls>[number]["kind"]) =>
  repoFiles(UI_DIRECTORIES, /\.tsx$/)
    .filter((file) => !isTestPath(file) && !file.startsWith(BASE_COMPONENTS))
    .flatMap((file) => nativeControls(file))
    .filter((control) => control.kind === kind);

describe("buttons, fields and choices", { timeout: REPO_SCAN_TIMEOUT_MS }, () => {
  it("come from components/ui, and the places that still write their own only get fewer", () => {
    expect(openPlaces("native-controls", controls("control"))).toEqual([]);
  });

  it("cover a whole surface or are dragged only where a reason stands", () => {
    expect(outsideExceptions(controls("click area"), CLICK_AREA_EXCEPTIONS)).toEqual([]);
    expect(outsideExceptions(controls("handle"), HANDLE_EXCEPTIONS)).toEqual([]);
  });
});
