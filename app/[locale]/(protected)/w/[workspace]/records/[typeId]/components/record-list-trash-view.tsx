"use client";

import type { TrashedRecordInfo } from "@/features/trash/trash.schema";

import { useEffect } from "react";
import { observer } from "mobx-react-lite";
import { useTranslations } from "next-intl";
import { RotateCcw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { recordSurfaceKey } from "@/core/data-view/data-view-keys";
import { runUserAction } from "@/core/errors/report-application-error";
import { useRootStore } from "@/core/stores/root-store.provider";
import { serverRenderedClient } from "@/core/utils/server-rendered-client";
import { useRouter } from "@/i18n/navigation";

import { RecordTrashBanner } from "./record-trash-banner";

type Props = { label: string; trash: TrashedRecordInfo; typeId: string };

const RecordListTrashContent = observer(function RecordListTrashContent({ label, trash, typeId }: Props) {
  const t = useTranslations();
  const router = useRouter();
  const { layoutStore, trashStore } = useRootStore();
  const busy = trashStore.isMutating || trashStore.isRestoring(trash.itemId);
  useEffect(() => {
    const key = recordSurfaceKey(typeId);
    layoutStore.setRuntimeIdentity({ scope: "entity", key, title: label, pictureUrl: null, avatarKind: null });
    return () => layoutStore.clearRuntimeIdentity("entity", key);
  }, [label, layoutStore, typeId]);
  return (
    <div className="flex flex-col py-3" data-record-list-trash="">
      <h2 className="px-4 text-lg font-semibold md:px-6">{label}</h2>

      <RecordTrashBanner trash={trash} />

      {trash.canRestore && (
        <div className="px-4 md:px-6">
          <Button
            disabled={busy}
            id="record-list-restore"
            variant="secondary"
            onClick={() => runUserAction(() => trashStore.restoreItems([trash.itemId], () => router.refresh()))}
          >
            <RotateCcw />

            {t("Trash.restore")}
          </Button>
        </div>
      )}
    </div>
  );
});

export const RecordListTrashView = serverRenderedClient(RecordListTrashContent);
