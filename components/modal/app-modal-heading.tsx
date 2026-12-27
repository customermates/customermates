import { AppCardHeader } from "@/components/card/app-card-header";
import { cn } from "@/core/utils/cn";

import { AppModalTitle } from "./app-modal";

export const APP_MODAL_TITLE_CLASS = "text-lg leading-7 font-medium tracking-tight";

type Props = { title: string; kind?: string };

export function AppModalHeading({ title, kind }: Props) {
  return (
    <AppCardHeader>
      <div>
        <AppModalTitle className={cn("truncate", APP_MODAL_TITLE_CLASS)}>{title}</AppModalTitle>

        {kind && <p className="truncate text-sm text-subdued">{kind}</p>}
      </div>
    </AppCardHeader>
  );
}
