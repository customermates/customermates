"use client";

import { CircleCheckIcon, InfoIcon, OctagonXIcon, TriangleAlertIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import { Toaster as Sonner, type ToasterProps } from "sonner";
import { ButtonSpinner } from "./spinner";

const Toaster = ({ ...props }: ToasterProps) => {
  const t = useTranslations();
  const { theme = "system" } = useTheme();

  return (
    <Sonner
      closeButton
      richColors
      className="toaster group"
      containerAriaLabel={t("Common.ariaLabels.notifications")}
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
        loading: <ButtonSpinner className="size-4" />,
      }}
      mobileOffset={{
        bottom: "calc(var(--viewport-gutter) + var(--safe-bottom) + var(--unsaved-changes-bar-clearance, 0px))",
        left: "calc(var(--viewport-gutter) + var(--safe-left))",
        right: "calc(var(--viewport-gutter) + var(--safe-right))",
        top: "calc(var(--viewport-gutter) + var(--safe-top))",
      }}
      offset={{
        bottom: "calc(1.5rem + var(--safe-bottom) + var(--unsaved-changes-bar-clearance, 0px))",
        left: "calc(1.5rem + var(--safe-left))",
        right: "calc(1.5rem + var(--safe-right) + var(--assistant-clearance))",
        top: "calc(1.5rem + var(--safe-top))",
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius)",
          "--width": "min(480px, calc(100dvw - 2 * var(--viewport-gutter)))",
          fontFamily: "inherit",
        } as React.CSSProperties
      }
      theme={theme as ToasterProps["theme"]}
      toastOptions={{
        classNames: {
          toast: "group/toast whitespace-pre-line leading-relaxed items-start",
          content:
            "max-h-[calc(var(--overlay-block-budget)/2)] overflow-y-auto overscroll-contain group-data-[type=warning]/toast:text-popover-foreground",
        },
        closeButtonAriaLabel: t("Common.actions.close"),
      }}
      {...props}
    />
  );
};

export { Toaster };
