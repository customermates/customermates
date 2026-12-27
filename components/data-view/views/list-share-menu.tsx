"use client";

import type { BaseDataViewStore, HasId } from "@/core/base/base-data-view.store";
import type { DataViewChipDto } from "@/core/data-view/data-view-state.schema";
import type { PublicFormDto } from "@/features/public-form/public-form.schema";

import { ClipboardList, Link2, Users } from "lucide-react";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { PublicFormDialog } from "@/components/public-form/public-form-dialog";
import { useAfterTopBarMenu } from "@/components/shared/top-bar-menu";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { reportApplicationError } from "@/core/errors/report-application-error";
import { useRootStore } from "@/core/stores/root-store.provider";
import { cn } from "@/core/utils/cn";
import { copyToClipboard } from "@/core/utils/clipboard";

import { ShareViewDialog } from "./share-view-dialog";
import { surfaceKeyOf, viewLink } from "./view-actions";

export function shareableView(views: readonly DataViewChipDto[], activeViewKey: string): DataViewChipDto | null {
  const view = views.find((candidate) => candidate.id === activeViewKey);
  return view && !view.sharedBy ? view : null;
}

type PublicFormSummary = { status: "loading" } | { status: "none" } | { status: "ready"; form: PublicFormDto };

function MenuRow({ title, description, address }: { title: string; description: string; address?: boolean }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      <span>{title}</span>

      <span className={cn("text-xs text-muted-foreground", address && "truncate")} data-share-menu-description="">
        {description}
      </span>
    </span>
  );
}

const PublicFormItems = observer(function PublicFormItems({ typeId, onOpen }: { typeId: string; onOpen: () => void }) {
  const t = useTranslations();
  const { publicFormActions } = useRootStore();
  const [summary, setSummary] = useState<PublicFormSummary>({ status: "loading" });

  useEffect(() => {
    let active = true;
    publicFormActions
      .loadEditor(typeId)
      .then((result) => {
        if (!active) return;
        setSummary(result.ok && result.data.form ? { status: "ready", form: result.data.form } : { status: "none" });
      })
      .catch((error: unknown) => {
        if (active) setSummary({ status: "none" });
        reportApplicationError(error);
      });
    return () => {
      active = false;
    };
  }, [publicFormActions, typeId]);

  const form = summary.status === "ready" ? summary.form : null;
  const description =
    summary.status === "loading"
      ? t("PublicForm.dialog.loading")
      : form
        ? t("PublicForm.dialog.status", {
            state: form.enabled ? "on" : "off",
            count: form.submissionCount,
          })
        : t("PublicForm.dialog.none");

  return (
    <>
      <DropdownMenuItem data-share-public-form="" onSelect={onOpen}>
        <ClipboardList className="size-4" />

        <MenuRow description={description} title={t("PublicForm.dialog.menu")} />
      </DropdownMenuItem>

      {form ? (
        <DropdownMenuItem
          data-share-public-form-link=""
          onSelect={() => {
            copyToClipboard(form.url)
              .then((copied) => {
                if (copied) toast.success(t("PublicForm.dialog.linkCopied"));
              })
              .catch(reportApplicationError);
          }}
        >
          <Link2 className="size-4" />

          <MenuRow address description={form.url} title={t("PublicForm.dialog.copyLink")} />
        </DropdownMenuItem>
      ) : null}
    </>
  );
});

export type ListShareTarget = { kind: "form" } | { kind: "view"; viewId: string; link: string };

export const ListShareRows = observer(function ListShareRows<E extends HasId>({
  store,
  typeId,
  onShare,
}: {
  store: BaseDataViewStore<E>;
  typeId: string;
  onShare: (target: ListShareTarget) => void;
}) {
  const t = useTranslations();
  const pathname = usePathname();
  const afterClose = useAfterTopBarMenu();
  const view = shareableView(store.views, store.activeViewKey);

  return (
    <>
      <PublicFormItems typeId={typeId} onOpen={() => afterClose(() => onShare({ kind: "form" }))} />

      <DropdownMenuItem
        data-share-view=""
        disabled={!view}
        onSelect={() => {
          if (!view) return;
          const link = viewLink(
            store.viewPathname ?? pathname,
            view.id,
            store.viewPathname ? surfaceKeyOf(store) : undefined,
          );
          afterClose(() => onShare({ kind: "view", viewId: view.id, link }));
        }}
      >
        <Users className="size-4" />

        <MenuRow
          description={view ? view.name : t("DataView.share.saveViewFirst")}
          title={t("DataView.share.thisView")}
        />
      </DropdownMenuItem>
    </>
  );
});

export const ListShareDialogs = observer(function ListShareDialogs<E extends HasId>({
  store,
  typeId,
  listLabel,
  target,
  onClose,
}: {
  store: BaseDataViewStore<E>;
  typeId: string;
  listLabel: string;
  target: ListShareTarget | null;
  onClose: () => void;
}) {
  if (!target) return null;
  if (target.kind === "form") return <PublicFormDialog listLabel={listLabel} typeId={typeId} onClose={onClose} />;

  return (
    <ShareViewDialog
      kind="list"
      link={target.link}
      view={store.views.find((candidate) => candidate.id === target.viewId) ?? null}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      onShared={() => store.refresh()}
    />
  );
});
