import type { SolutionCaptureTheme } from "@/core/solutions/solution-captures";

import { getImageProps } from "next/image";

import { THEME_VARIANTS } from "./theme-variants";

export type SolutionStagePictures = Record<SolutionCaptureTheme, { height: number; src: string; width: number }>;

type Props = {
  alt: string;
  eager?: boolean;
  name: string;
  phonePoster?: SolutionStagePictures;
  poster: SolutionStagePictures;
  sizes: string;
};

export const PHONE_STAGE_MEDIA = "(min-width: 40rem)";

export function SolutionStageImage({ alt, eager, name, phonePoster, poster, sizes }: Props) {
  return THEME_VARIANTS.map(({ className, theme }) => {
    const image = poster[theme];
    const { props } = getImageProps({ alt, height: image.height, sizes, src: image.src, width: image.width });
    const phone = phonePoster?.[theme];
    const phoneProps = phone
      ? getImageProps({ alt, height: phone.height, sizes: "19rem", src: phone.src, width: phone.width }).props
      : undefined;
    const shown = phoneProps ?? props;

    return (
      <picture key={theme} className={`block ${className}`}>
        {phoneProps ? (
          <source
            height={image.height}
            media={PHONE_STAGE_MEDIA}
            sizes={props.sizes}
            srcSet={props.srcSet}
            width={image.width}
          />
        ) : null}

        {/* eslint-disable-next-line @next/next/no-img-element -- getImageProps keeps next/image optimization */}
        <img
          {...shown}
          alt={alt}
          className={
            phoneProps
              ? "block h-auto w-full max-sm:aspect-[39/64] max-sm:object-cover max-sm:object-left-top"
              : "block h-auto w-full"
          }
          data-solution-stage-capture={name}
          decoding="async"
          fetchPriority={eager ? "high" : undefined}
          loading={eager ? "eager" : "lazy"}
        />
      </picture>
    );
  });
}
