"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { BaseModalStore } from "@/core/base/base-modal.store";
import type { AppModalActionProps } from "./app-modal-action";

import { observer } from "mobx-react-lite";

import { VisuallyHidden } from "radix-ui";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from "@/components/ui/drawer";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { OVERLAY_SIDE_SHEET_CLASS, OVERLAY_TOPMOST_LAYER_CLASS } from "@/components/ui/overlay-contract";
import { useOverlayFocusReturn } from "@/components/ui/use-overlay-focus-return";
import { cn } from "@/core/utils/cn";
import { useIsWiderThan } from "@/hooks/use-media-query";
import { useClientReady } from "@/core/utils/use-client-ready";

import { DiscardChangesDialog } from "./confirm-dialog";
import { AppModalCloseContext } from "./app-modal-close-context";
import { OverlayDismissGuardContext, useOwnOverlayDismissGuard } from "./overlay-dismiss-guard";
import { AppModalActionRail, APP_MODAL_ACTION_RAIL_CLASS, appModalActionSlots } from "./app-modal-action";
import { keepOpenForAssistantSurface, releaseFocusToAssistantSurface } from "./assistant-surface";

const LOCAL_ESCAPE_ATTRIBUTE = "data-local-escape";

function keepOpenForOverlayEscape(event: KeyboardEvent) {
  keepOpenForAssistantSurface(event);
  if (event.target instanceof Element && event.target.closest(`[${LOCAL_ESCAPE_ATTRIBUTE}]`)) event.preventDefault();
}

export type AppModalActions = readonly AppModalActionProps[];

type AppModalSurface = "dialog" | "drawer" | "sheet";

const AppModalSurfaceContext = createContext<AppModalSurface>("dialog");

export function AppModalTitle({ className, children }: { className?: string; children: ReactNode }) {
  const surface = useContext(AppModalSurfaceContext);
  const Title = surface === "sheet" ? SheetTitle : surface === "drawer" ? DrawerTitle : DialogTitle;
  return <Title className={className}>{children}</Title>;
}

export function AppModalName({ children }: { children: ReactNode }) {
  const surface = useContext(AppModalSurfaceContext);
  const Title = surface === "sheet" ? SheetTitle : surface === "drawer" ? DrawerTitle : DialogTitle;
  return (
    <Title asChild>
      <span className="sr-only">{children}</span>
    </Title>
  );
}

export type ModalSize = "sm" | "md" | "lg" | "xl" | "3xl" | "5xl";

const sizeClassMap: Record<ModalSize, string> = {
  sm: "sm:max-w-sm",
  md: "sm:max-w-md",
  lg: "sm:max-w-lg",
  xl: "sm:max-w-xl",
  "3xl": "sm:max-w-3xl",
  "5xl": "sm:max-w-5xl",
};

type SharedProps = {
  title: ReactNode;
  actions?: AppModalActions;
  controls?: { node: ReactNode; slots: number };
  description?: ReactNode;
  layerClassName?: string;
  size?: ModalSize;
  children: ReactNode;
  focusReturnTarget?: HTMLElement | null;
  focusReturnFallback?: HTMLElement | null;
  onCloseAutoFocus?: (event: Event) => void;
  sheet?: boolean;
  bodyClassName?: string;
  focusContentOnOpen?: boolean;
  initialFocus?: string;
  titleInContent?: boolean;
  visibleTitle?: boolean;
  guardsUnsavedChanges?: boolean;
};

type StoreProps = { store: BaseModalStore; open?: never; onClose?: never };
type ControlledProps = { store?: never; open: boolean; onClose: () => void };
type Props = SharedProps & (StoreProps | ControlledProps);

function hasStore(props: Props): props is SharedProps & StoreProps {
  return props.store !== undefined;
}

const INITIAL_FOCUS_CANDIDATES =
  "input:not([type='hidden']), select, textarea, button, [contenteditable='true'], [tabindex]";
const INITIAL_FOCUS_EXCLUDED =
  '[data-slot="app-modal-actions"], [data-slot="dialog-close"], [data-slot="drawer-close"], [data-slot="sheet-close"], [data-slot="tooltip-trigger"]';

function focusFirstContentControl(event: Event) {
  const content = event.currentTarget;
  if (!(content instanceof HTMLElement)) return;

  event.preventDefault();
  for (const candidate of content.querySelectorAll<HTMLElement>(INITIAL_FOCUS_CANDIDATES)) {
    if (candidate.tabIndex < 0 || candidate.closest(INITIAL_FOCUS_EXCLUDED)) continue;

    candidate.focus({ preventScroll: true });
    if (document.activeElement !== candidate) continue;

    if (candidate instanceof HTMLInputElement) candidate.select();
    return;
  }
  content.focus({ preventScroll: true });
}

export const AppModal = observer((props: Props) => {
  const { title, actions = [], description, layerClassName, size = "md", children } = props;
  const store = hasStore(props) ? props.store : undefined;
  const clientReady = useClientReady();
  const isOpen = clientReady && (hasStore(props) ? props.store.isOpen : props.open);
  const navigationGuard = store?.rootStore.navigationGuard;
  const releaseFocus = layerClassName === OVERLAY_TOPMOST_LAYER_CLASS ? undefined : releaseFocusToAssistantSurface;
  const isWide = useIsWiderThan("md");
  const [presentation, setPresentation] = useState({ open: isOpen, wide: isWide });
  if (presentation.open !== isOpen) setPresentation({ open: isOpen, wide: isOpen ? isWide : presentation.wide });
  const actionCount = appModalActionSlots(actions) + (props.controls?.slots ?? 0);
  const hasActions = actionCount > 0;

  const focusReturn = useOverlayFocusReturn(
    isOpen,
    store?.focusReturnTarget ?? props.focusReturnTarget,
    store?.focusReturnFallback ?? props.focusReturnFallback,
  );

  function handleCloseAutoFocus(event: Event) {
    props.onCloseAutoFocus?.(event);
    if (!event.defaultPrevented) focusReturn.onCloseAutoFocus(event);
  }

  function handleOpenAutoFocus(event: Event) {
    focusReturn.onOpenAutoFocus();
    if (props.focusContentOnOpen || props.initialFocus) {
      event.preventDefault();
      const content = event.currentTarget;
      if (!(content instanceof HTMLElement)) return;
      const first = props.initialFocus ? content.querySelector<HTMLElement>(props.initialFocus) : null;
      (first ?? content).focus({ preventScroll: true });
      return;
    }
    if (hasActions) focusFirstContentControl(event);
  }

  useEffect(() => {
    if (!store || !isOpen || !navigationGuard) return;
    navigationGuard.register(store);
    return () => navigationGuard.unregister(store);
  }, [isOpen, navigationGuard, store]);

  function requestClose() {
    if (store?.withUnsavedChangesGuard && store?.hasUnsavedChanges) {
      store.setIsClosingWithGuard(true);
      return;
    }
    if (hasStore(props)) props.store.close();
    else props.onClose();
  }

  const dismissGuard = useOwnOverlayDismissGuard();
  const modalClose = {
    requestClose,
    guardsUnsavedChanges: Boolean(store?.withUnsavedChangesGuard ?? props.guardsUnsavedChanges),
  };

  function handleOpenChange(next: boolean) {
    if (!next && !dismissGuard.shouldKeepOpen()) requestClose();
  }

  return (
    <>
      {props.sheet ? (
        <Sheet open={isOpen} onOpenChange={handleOpenChange}>
          <SheetContent
            className={cn(OVERLAY_SIDE_SHEET_CLASS, layerClassName)}
            data-overlay-action-count={hasActions ? actionCount : undefined}
            data-overlay-actions={hasActions ? "" : undefined}
            side="right"
            onBlur={releaseFocus}
            onEscapeKeyDown={keepOpenForOverlayEscape}
            onInteractOutside={keepOpenForAssistantSurface}
            {...(!description ? { "aria-describedby": undefined } : {})}
            {...focusReturn}
            onCloseAutoFocus={handleCloseAutoFocus}
            onOpenAutoFocus={handleOpenAutoFocus}
          >
            {props.visibleTitle ? (
              <SheetHeader
                className={cn(
                  "pr-[calc(1.5rem+var(--safe-right))] pl-[calc(1.5rem+var(--safe-left))]",
                  "in-data-overlay-close:pr-14",
                  "in-data-[overlay-action-count=1]:pr-24!",
                  "in-data-[overlay-action-count=2]:pr-36!",
                  "in-data-[overlay-action-count=3]:pr-46!",
                  "in-data-[overlay-action-count=4]:pr-57!",
                )}
              >
                <SheetTitle>{title}</SheetTitle>

                {description ? <SheetDescription>{description}</SheetDescription> : null}
              </SheetHeader>
            ) : (
              <VisuallyHidden.Root>
                {props.titleInContent ? null : <SheetTitle>{title}</SheetTitle>}

                {description ? <SheetDescription>{description}</SheetDescription> : null}
              </VisuallyHidden.Root>
            )}

            <AppModalActionRail
              actions={actions}
              className={APP_MODAL_ACTION_RAIL_CLASS}
              controls={props.controls?.node}
            />

            <OverlayDismissGuardContext.Provider value={dismissGuard.guard}>
              <AppModalCloseContext.Provider value={modalClose}>
                <SheetBody className={props.bodyClassName}>
                  <AppModalSurfaceContext.Provider value="sheet">{children}</AppModalSurfaceContext.Provider>
                </SheetBody>
              </AppModalCloseContext.Provider>
            </OverlayDismissGuardContext.Provider>
          </SheetContent>
        </Sheet>
      ) : presentation.wide ? (
        <Dialog open={isOpen} onOpenChange={handleOpenChange}>
          <DialogContent
            className={cn(
              "flex flex-col gap-0 border-0 bg-transparent p-0 shadow-none",
              sizeClassMap[size],
              layerClassName,
            )}
            data-overlay-action-count={hasActions ? actionCount : undefined}
            data-overlay-actions={hasActions ? "" : undefined}
            overlayClassName={layerClassName}
            onBlur={releaseFocus}
            onEscapeKeyDown={keepOpenForOverlayEscape}
            onInteractOutside={keepOpenForAssistantSurface}
            {...(!description ? { "aria-describedby": undefined } : {})}
            {...focusReturn}
            onCloseAutoFocus={handleCloseAutoFocus}
            onOpenAutoFocus={handleOpenAutoFocus}
          >
            <VisuallyHidden.Root>
              {props.titleInContent ? null : <DialogTitle>{title}</DialogTitle>}

              {description ? <DialogDescription>{description}</DialogDescription> : null}
            </VisuallyHidden.Root>

            <AppModalActionRail
              actions={actions}
              className={APP_MODAL_ACTION_RAIL_CLASS}
              controls={props.controls?.node}
            />

            <OverlayDismissGuardContext.Provider value={dismissGuard.guard}>
              <AppModalCloseContext.Provider value={modalClose}>
                <AppModalSurfaceContext.Provider value="dialog">{children}</AppModalSurfaceContext.Provider>
              </AppModalCloseContext.Provider>
            </OverlayDismissGuardContext.Provider>
          </DialogContent>
        </Dialog>
      ) : (
        <Drawer autoFocus open={isOpen} repositionInputs={false} onOpenChange={handleOpenChange}>
          <DrawerContent
            className={cn("gap-0", layerClassName)}
            data-overlay-action-count={hasActions ? actionCount : undefined}
            data-overlay-actions={hasActions ? "" : undefined}
            overlayClassName={layerClassName}
            onBlur={releaseFocus}
            onEscapeKeyDown={keepOpenForOverlayEscape}
            onInteractOutside={keepOpenForAssistantSurface}
            {...(!description ? { "aria-describedby": undefined } : {})}
            {...focusReturn}
            onCloseAutoFocus={handleCloseAutoFocus}
            onOpenAutoFocus={handleOpenAutoFocus}
          >
            <VisuallyHidden.Root>
              {props.titleInContent ? null : <DrawerTitle>{title}</DrawerTitle>}

              {description ? <DrawerDescription>{description}</DrawerDescription> : null}
            </VisuallyHidden.Root>

            <AppModalActionRail
              actions={actions}
              className={APP_MODAL_ACTION_RAIL_CLASS}
              controls={props.controls?.node}
            />

            <OverlayDismissGuardContext.Provider value={dismissGuard.guard}>
              <AppModalCloseContext.Provider value={modalClose}>
                <AppModalSurfaceContext.Provider value="drawer">{children}</AppModalSurfaceContext.Provider>
              </AppModalCloseContext.Provider>
            </OverlayDismissGuardContext.Provider>
          </DrawerContent>
        </Drawer>
      )}

      {store && (
        <DiscardChangesDialog
          open={store.isClosingWithGuard}
          onCancel={() => store.setIsClosingWithGuard(false)}
          onConfirm={() => store.close()}
        />
      )}
    </>
  );
});
