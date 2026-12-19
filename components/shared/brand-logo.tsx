import type { ComponentProps } from "react";

import { cn } from "@/core/utils/cn";

type Props = Omit<ComponentProps<"img">, "src" | "alt"> & { src: string; name: string };

export function BrandLogo({ src, name, className, ...props }: Props) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- brand logos come from arbitrary remote hosts that next/image does not allow
    <img
      alt={name}
      className={cn("max-h-8 w-auto max-w-40 shrink-0 rounded-md object-contain", className)}
      data-brand-logo=""
      decoding="async"
      src={src}
      {...props}
    />
  );
}
