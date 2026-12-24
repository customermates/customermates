import { AppCardHeader } from "@/components/card/app-card-header";

import { AppModalTitle } from "./app-modal";

type Props = { title: string; kind?: string };

export function AppModalHeading({ title, kind }: Props) {
  return (
    <AppCardHeader>
      <div>
        <AppModalTitle className="truncate text-lg leading-7 font-medium tracking-tight">{title}</AppModalTitle>

        {kind && <p className="truncate text-sm text-subdued">{kind}</p>}
      </div>
    </AppCardHeader>
  );
}
