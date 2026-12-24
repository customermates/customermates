import { Fragment } from "react";

import { HIT_HEIGHT_CLASS } from "@/components/ui/hit-area";
import { SUPPORT_EMAIL } from "@/core/config/brand";
import { cn } from "@/core/utils/cn";

const [MAILBOX, HOST] = SUPPORT_EMAIL.split("@");

export function TextWithMailLink({ children: text }: { children: string }) {
  const [before, ...parts] = text.split(SUPPORT_EMAIL);

  return (
    <>
      {before}

      {parts.map((part, index) => (
        <Fragment key={index}>
          <a
            className={cn("inline-link inline-block hyphens-none", HIT_HEIGHT_CLASS, "max-sm:before:h-11")}
            href={`mailto:${SUPPORT_EMAIL}`}
          >
            {`${MAILBOX}@`}

            <wbr />

            {HOST}
          </a>

          {part}
        </Fragment>
      ))}
    </>
  );
}
