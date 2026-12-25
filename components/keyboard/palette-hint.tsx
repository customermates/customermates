import type { ReactNode } from "react";

import { Kbd } from "./shortcut-keys";

export function PaletteHint({ label, symbol }: { label: string; symbol: ReactNode }) {
  return (
    <div className="flex items-center gap-1.5 whitespace-nowrap">
      <Kbd>{symbol}</Kbd>

      <span>{label}</span>
    </div>
  );
}
