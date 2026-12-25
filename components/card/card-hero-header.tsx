import type { ReactNode } from "react";

import { ThemedImage } from "@/components/shared/themed-image";

import { AppCardHeader } from "./app-card-header";
import { ButtonSpinner } from "@/components/ui/spinner";

type Props = {
  alt?: string;
  subtitle?: ReactNode;
  title: string;
  isLoading?: boolean;
};

export function CardHeroHeader({ alt = "", subtitle, title, isLoading }: Props) {
  return (
    <AppCardHeader className="text-center flex-col gap-2">
      {isLoading ? (
        <ButtonSpinner className="size-8" />
      ) : (
        <ThemedImage
          alt={alt}
          className="inline-block rounded-lg object-contain select-none"
          height={48}
          loading="eager"
          src="customermates-square.svg"
          width={48}
        />
      )}

      <h1 className="text-x-2xl mt-4">{title}</h1>

      {subtitle && (
        <span className="text-x-sm text-subdued min-w-0 max-w-full [overflow-wrap:anywhere]">{subtitle}</span>
      )}
    </AppCardHeader>
  );
}
