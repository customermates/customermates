"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { observer } from "mobx-react-lite";
import { Send, Check, ChevronDown, Paperclip, Smile } from "lucide-react";
import { Action, Resource } from "@/generated/prisma";

import type { MessagingProvider } from "@/generated/prisma";
import type { NewThreadTarget } from "./thread-compose.store";
import type { LinkedinProduct } from "@/ee/messaging/provider";
import type { EmailMarkdownEditorHandle } from "@/components/editor/email-markdown-editor";

import { LINKEDIN_PRODUCTS } from "@/ee/messaging/provider";
import { isEmailProvider } from "@/features/records/record-identity-provider";
import { useHydratedIntlStore } from "@/core/stores/use-hydrated-intl-store";

import { attachmentSubtitle, describeFile, downloadLocalFile } from "./attachment-classify";
import { AttachmentRow } from "./attachment-row";
import { AppChip } from "@/components/chip/app-chip";
import { useBottomBarClearance } from "@/components/forms/use-bottom-bar-clearance";
import { fieldDescribedBy } from "@/components/forms/field-ids";
import { AppForm } from "@/components/forms/form-context";
import { FormFieldNotes } from "@/components/forms/form-field-notes";
import { FormInput } from "@/components/forms/form-input";
import { FormInputChips } from "@/components/forms/form-input-chips";
import { FormTextarea } from "@/components/forms/form-textarea";
import { EmailMarkdownEditor } from "@/components/editor/email-markdown-editor";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  FOCUS_EDGE_CLASS,
  FOCUS_FRAME_CLASS,
  FOCUS_IN_FRAME_CLASS,
  FOCUS_OPENER_CLASS,
} from "@/components/ui/focus-line";
import { focusLost, lateFocus, writesElsewhere } from "@/components/ui/late-focus";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useAfterOverlayClose } from "@/components/ui/use-after-overlay-close";
import { ButtonSpinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/core/utils/cn";
import { useRootStore } from "@/core/stores/root-store.provider";
import { useTouchInput } from "@/hooks/use-touch-input";
import { usePathname, useRouter } from "@/i18n/navigation";

import { ComposerSignature } from "./composer-signature";
import { ComposerDraftFiles } from "./composer-draft-files";
import { DraftConflictBar } from "./draft-conflict-bar";
import { runUserAction } from "@/core/errors/report-application-error";
import { defaultEmailSettings } from "@/ee/messaging/email-settings";
import { isShortcutPress } from "@/components/keyboard/shortcut-registry";

const ADDRESS_FIELD_CLASS = cn("min-h-7 border-0 bg-transparent p-0 text-sm shadow-none", FOCUS_IN_FRAME_CLASS);

const COMPOSER_EMOJIS = [
  "😀",
  "😁",
  "😂",
  "🤣",
  "😊",
  "😍",
  "😘",
  "😎",
  "🤔",
  "😅",
  "😉",
  "🙃",
  "😴",
  "🥳",
  "😇",
  "🤯",
  "👍",
  "👎",
  "👏",
  "🙌",
  "🙏",
  "💪",
  "🤝",
  "👀",
  "🔥",
  "✨",
  "🎉",
  "❤️",
  "💯",
  "✅",
  "❌",
  "⚡",
  "🚀",
  "💡",
  "📈",
  "⭐",
  "💬",
  "👋",
  "🫶",
  "🤞",
];

const LINKEDIN_PRODUCT_LABELS: Record<LinkedinProduct, string> = {
  classic: "Classic",
  sales_navigator: "Sales Navigator InMail",
  recruiter: "Recruiter InMail",
};

const RECIPIENT_ROW_CLASS =
  "flex items-center gap-2 px-3 py-1 has-[[role=alert]]:items-start has-[[role=alert]]:[&>span]:leading-7";

type Props = {
  provider: MessagingProvider;
  threadId?: string;
  defaultSubject?: string | null;
  defaultRecipients?: string[];
  defaultCc?: string[];
  bare?: boolean;
  newThreadTarget?: NewThreadTarget | null;
};

export const ThreadReplyComposer = observer(
  ({ threadId, provider, defaultSubject, defaultRecipients, defaultCc, bare, newThreadTarget }: Props) => {
    const t = useTranslations();
    const recipientLabelId = useId();
    const intlStore = useHydratedIntlStore();
    const rootStore = useRootStore();
    const router = useRouter();
    const pathname = usePathname();
    const { userStore, threadComposeStore, connectedAccountsStore, recordWorkspaceStore } = rootStore;
    const touchInput = useTouchInput();
    const composerRef = useRef<HTMLDivElement>(null);
    const replyButtonRef = useRef<HTMLButtonElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const emailEditorRef = useRef<EmailMarkdownEditorHandle>(null);
    const initializedThreadId = useRef<string | null>(null);
    const mounted = useRef(false);
    const [emojiOpen, setEmojiOpen] = useState(false);
    const { defer: keepFocusInMessage, onCloseAutoFocus: onEmojiCloseAutoFocus } = useAfterOverlayClose();
    const isEmail = isEmailProvider(provider);
    const { cursorVersion } = threadComposeStore;
    const isOwn = bare || threadComposeStore.belongsTo(threadId);
    const isOpen = isOwn && (bare || threadComposeStore.isOpen);
    const isLent = !isOwn && (threadComposeStore.isDetachedNewThread || Boolean(recordWorkspaceStore.editor?.isOpen));
    const wasOpen = bare ? !threadComposeStore.hasComposedContent : threadComposeStore.form.threadId === threadId;
    const shown = useRef({ isOpen: isOpen && wasOpen, cursorVersion });

    useEffect(() => {
      mounted.current = true;
      return () => {
        mounted.current = false;
        threadComposeStore.collapse();
      };
    }, [threadComposeStore]);

    function insertEmoji(emoji: string) {
      keepFocusInMessage(() => undefined);
      if (threadComposeStore.isEmail) {
        emailEditorRef.current?.insertText(emoji);
        setEmojiOpen(false);
        return;
      }

      const el = document.getElementById("inbox-reply-input") as HTMLTextAreaElement | null;
      const current = (threadComposeStore.getValue("body") as string | undefined) ?? "";
      const start = el?.selectionStart ?? current.length;
      const end = el?.selectionEnd ?? current.length;

      const moveFocus = lateFocus();
      threadComposeStore.onChange("body", current.slice(0, start) + emoji + current.slice(end));
      setEmojiOpen(false);

      moveFocus(() => {
        const node = document.getElementById("inbox-reply-input") as HTMLTextAreaElement | null;
        const caret = start + emoji.length;
        node?.setSelectionRange(caret, caret);
        return node;
      });
    }

    useEffect(() => {
      if (!threadId || isLent) return;
      if (isOwn && initializedThreadId.current === threadId) return;
      if (
        threadComposeStore.sourceContextKey &&
        threadComposeStore.detachNewThread(threadComposeStore.sourceContextKey)
      )
        return;

      initializedThreadId.current = threadId;
      if (threadComposeStore.form.threadId === threadId) return;
      if (newThreadTarget) {
        const sourcePathname = window.location.pathname;
        threadComposeStore.initializeNewThread({
          replyThreadId: threadId,
          provider,
          ...newThreadTarget,
          onSent: (sentThreadId) => {
            if (!mounted.current || window.location.pathname !== sourcePathname) return false;
            const params = new URLSearchParams(window.location.search);
            if (params.get("threadId") !== threadId) return false;
            if (sentThreadId) params.set("threadId", sentThreadId);
            else params.delete("threadId");
            const query = params.toString();
            router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
            return true;
          },
        });
        return;
      }
      threadComposeStore.initialize({
        provider,
        threadId,
        defaultSubject,
        defaultRecipients,
        defaultCc,
      });
    }, [
      threadComposeStore,
      isOwn,
      isLent,
      provider,
      threadId,
      defaultSubject,
      defaultRecipients,
      defaultCc,
      newThreadTarget,
      pathname,
      router,
    ]);

    useEffect(() => {
      const opened = isOpen && !shown.current.isOpen;
      const asked = cursorVersion !== shown.current.cursorVersion;
      shown.current = { isOpen, cursorVersion };
      if (!isOwn || (!opened && !asked)) return;
      const composer = composerRef.current;
      const mayMove = bare && opened ? !writesElsewhere(composer) : focusLost(composer);
      if (!mayMove && !composer?.contains(document.activeElement)) return;
      if (composer?.closest('[data-state="closed"]')) return;
      if (!isOpen) {
        replyButtonRef.current?.focus();
        return;
      }
      if (touchInput && (bare || isEmail || !opened)) return;
      if (isEmail) {
        emailEditorRef.current?.focus();
        return;
      }
      const field = composer?.querySelector("textarea");
      field?.focus();
      if (opened) field?.setSelectionRange(field.value.length, field.value.length);
    }, [bare, isOwn, isOpen, cursorVersion, touchInput, isEmail]);

    useBottomBarClearance(composerRef, isOpen && !bare && !isEmail);

    function handleKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
      if (isShortcutPress(event.nativeEvent, "save")) {
        event.preventDefault();
        if ((!isNewThread || activeSender) && !draftConflict) runUserAction(() => threadComposeStore.send());
      }
    }

    if (!userStore.can(Resource.inboxMessages, Action.create)) return null;

    const { isLoading, isLinkedin, isNewThread, showCcBcc, editingDraftId, draftConflict, attachments, draftFiles } =
      threadComposeStore;
    const signatureAccountId = isNewThread
      ? (threadComposeStore.newThreadTarget?.connectedAccountId ?? null)
      : (rootStore.messagingThreadDetailStore.thread?.connectedAccountId ?? null);
    const emailAccount = signatureAccountId
      ? connectedAccountsStore.items.find((account) => account.id === signatureAccountId)
      : null;
    const emailSettings = emailAccount?.emailSettings ?? defaultEmailSettings();
    const linkedinProduct = threadComposeStore.form.linkedinProduct;
    const bodyError = threadComposeStore.getError("body")?.join(" ");

    const senders = isNewThread ? connectedAccountsStore.usableSendersFor(provider) : [];
    const activeSender = senders.find(
      (account) => account.id === threadComposeStore.newThreadTarget?.connectedAccountId,
    );
    const senderUnavailable = isNewThread && !activeSender;
    const senderProducts = activeSender?.linkedinProducts ?? [];
    const availableProducts = senderProducts.length
      ? LINKEDIN_PRODUCTS.filter((product) => senderProducts.includes(product))
      : LINKEDIN_PRODUCTS;
    const senderLabel = (account: (typeof senders)[number]) => {
      const name = account.displayName?.trim();
      if (name && account.emailAddress && name !== account.emailAddress) return `${name} · ${account.emailAddress}`;
      return account.emailAddress ?? name ?? t("Common.unnamed");
    };

    const form = (
      <AppForm
        className="flex flex-col"
        store={threadComposeStore}
        onSubmit={() => (senderUnavailable || draftConflict ? Promise.resolve() : threadComposeStore.send())}
      >
        <DraftConflictBar senderUnavailable={senderUnavailable} store={threadComposeStore} />

        {isNewThread && (senders.length > 1 || senderUnavailable) && (
          <div className="border-border flex items-center gap-2 border-b px-3 py-1">
            <span className="text-muted-foreground w-8 shrink-0 text-xs font-medium">{t("Inbox.compose.from")}</span>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  className={cn("min-w-0 rounded-md", FOCUS_EDGE_CLASS)}
                  disabled={isLoading || Boolean(threadComposeStore.newThreadTarget?.draftThreadId)}
                  type="button"
                >
                  <AppChip interactive endContent={<ChevronDown className="size-3" />} variant="secondary">
                    {activeSender ? senderLabel(activeSender) : t("Common.ariaLabels.selectOption")}
                  </AppChip>
                </button>
              </DropdownMenuTrigger>

              <DropdownMenuContent align="start">
                {senders.map((account) => (
                  <DropdownMenuItem
                    key={account.id}
                    onSelect={() => threadComposeStore.setNewThreadAccount(account.id)}
                  >
                    <Check className={account.id === activeSender?.id ? "size-4" : "size-4 opacity-0"} />

                    {senderLabel(account)}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}

        {isLinkedin && isNewThread && (
          <>
            {availableProducts.length > 1 && (
              <div className="border-border flex items-center gap-2 border-b px-3 py-1">
                <span className="text-muted-foreground shrink-0 text-xs font-medium">{t("Inbox.compose.sendAs")}</span>

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button className={cn("min-w-0 rounded-md", FOCUS_EDGE_CLASS)} disabled={isLoading} type="button">
                      <AppChip interactive endContent={<ChevronDown className="size-3" />} variant="secondary">
                        {LINKEDIN_PRODUCT_LABELS[linkedinProduct]}
                      </AppChip>
                    </button>
                  </DropdownMenuTrigger>

                  <DropdownMenuContent align="start">
                    {availableProducts.map((product) => (
                      <DropdownMenuItem
                        key={product}
                        onSelect={() => threadComposeStore.onChange("linkedinProduct", product)}
                      >
                        <Check className={product === linkedinProduct ? "size-4" : "size-4 opacity-0"} />

                        {LINKEDIN_PRODUCT_LABELS[product]}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            )}

            {linkedinProduct !== "classic" && (
              <>
                <FormInput
                  flush
                  className="h-9 text-sm"
                  containerClassName="border-border w-full border-b"
                  id="subject"
                  label={null}
                  placeholder={t("Inbox.compose.inmailSubjectPlaceholder")}
                />

                {linkedinProduct === "recruiter" && (
                  <FormInput
                    flush
                    className="h-9 text-sm"
                    containerClassName="border-border w-full border-b"
                    id="inmailSignature"
                    label={null}
                    placeholder={t("Inbox.compose.inmailSignaturePlaceholder")}
                  />
                )}
              </>
            )}
          </>
        )}

        {isEmail && (
          <>
            <FormInput
              flush
              className="h-9 text-sm"
              containerClassName="border-border w-full border-b"
              id="subject"
              label={null}
              placeholder={t("Inbox.compose.subjectPlaceholder")}
            />

            <div className={cn(RECIPIENT_ROW_CLASS, "border-border border-b")}>
              <span className="text-muted-foreground w-8 shrink-0 text-xs font-medium" id={`${recipientLabelId}-to`}>
                {t("Inbox.compose.toLabel")}
              </span>

              <FormInputChips
                arrayMode
                ariaLabelledBy={`${recipientLabelId}-to`}
                className={ADDRESS_FIELD_CLASS}
                containerClassName="flex-1"
                id="recipients"
                label={null}
                readOnly={isNewThread && Boolean(threadComposeStore.newThreadTarget?.draftThreadId)}
              />
            </div>

            {showCcBcc && (
              <div className="border-border flex flex-col border-b">
                <div className={RECIPIENT_ROW_CLASS}>
                  <span
                    className="text-muted-foreground w-8 shrink-0 text-xs font-medium"
                    id={`${recipientLabelId}-cc`}
                  >
                    {t("Inbox.compose.ccLabel")}
                  </span>

                  <FormInputChips
                    arrayMode
                    ariaLabelledBy={`${recipientLabelId}-cc`}
                    className={ADDRESS_FIELD_CLASS}
                    containerClassName="flex-1"
                    id="cc"
                    label={null}
                  />
                </div>

                <div className={cn(RECIPIENT_ROW_CLASS, "border-border border-t")}>
                  <span
                    className="text-muted-foreground w-8 shrink-0 text-xs font-medium"
                    id={`${recipientLabelId}-bcc`}
                  >
                    {t("Inbox.compose.bccLabel")}
                  </span>

                  <FormInputChips
                    arrayMode
                    ariaLabelledBy={`${recipientLabelId}-bcc`}
                    className={ADDRESS_FIELD_CLASS}
                    containerClassName="flex-1"
                    id="bcc"
                    label={null}
                  />
                </div>
              </div>
            )}
          </>
        )}

        {isEmail ? (
          <>
            <EmailMarkdownEditor
              ref={emailEditorRef}
              appearance={emailSettings.appearance}
              ariaDescribedBy={fieldDescribedBy("body", bodyError)}
              ariaLabel={t("Inbox.compose.writeReply")}
              className={cn(
                "rounded-none border-0 bg-transparent shadow-none [&_.ProseMirror]:max-h-[calc(0.4*var(--viewport-block))] [&_.ProseMirror]:overflow-y-auto",
                emailAccount?.signatureHtml ? "[&_.ProseMirror]:min-h-0" : "[&_.ProseMirror]:min-h-18",
                FOCUS_IN_FRAME_CLASS,
              )}
              disabled={isLoading}
              invalid={Boolean(bodyError)}
              placeholder={t("Inbox.compose.writeReply")}
              value={threadComposeStore.form.body}
              onChange={(value) => threadComposeStore.onChange("body", value)}
              onSubmitShortcut={() => {
                if (!draftConflict) runUserAction(() => threadComposeStore.send());
              }}
            />

            <FormFieldNotes inset domId="body" error={bodyError} />
          </>
        ) : (
          <FormTextarea
            flush
            className="max-h-[calc(0.4*var(--viewport-block))] min-h-14 resize-none pt-2.5 text-sm"
            containerClassName="w-full"
            id="body"
            inputId="inbox-reply-input"
            label={null}
            placeholder={t("Inbox.compose.typeMessage")}
            onKeyDown={handleKeyDown}
          />
        )}

        {attachments.length > 0 && (
          <div className="flex flex-col gap-1.5 px-3 pb-1.5">
            {attachments.map((file, index) => {
              const { Icon: FileTypeIcon, accent } = describeFile({
                mime: file.type,
                fileName: file.name,
              });
              return (
                <AttachmentRow
                  key={`${file.name}-${index}`}
                  accent={accent}
                  fileIcon={FileTypeIcon}
                  name={file.name}
                  removeLabel={t("Inbox.compose.attachRemove")}
                  subtitle={attachmentSubtitle(
                    t,
                    {
                      mime: file.type,
                      fileName: file.name,
                      size: file.size,
                    },
                    (value, options) => intlStore.formatNumber(value, options),
                  )}
                  onOpen={() => downloadLocalFile(file)}
                  onRemove={() => threadComposeStore.removeAttachment(index)}
                />
              );
            })}
          </div>
        )}

        {editingDraftId && draftFiles.length > 0 && (
          <ComposerDraftFiles
            draftMessageId={editingDraftId}
            files={draftFiles}
            onRemove={threadComposeStore.removeDraftFile}
          />
        )}

        <ComposerSignature connectedAccountId={signatureAccountId} />

        <div className="flex items-center justify-between gap-2 px-2 pt-0.5 pb-1.5">
          <div className="flex items-center gap-0.5">
            <input
              ref={fileInputRef}
              multiple
              className="hidden"
              disabled={isLoading}
              type="file"
              onChange={(event) => {
                threadComposeStore.addAttachments(Array.from(event.target.files ?? []));
                event.target.value = "";
              }}
            />

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  aria-label={t("Inbox.compose.attachFiles")}
                  disabled={isLoading}
                  size="icon-sm"
                  type="button"
                  variant="secondary"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Paperclip className="size-4" />
                </Button>
              </TooltipTrigger>

              <TooltipContent>{t("Inbox.compose.attachFiles")}</TooltipContent>
            </Tooltip>

            <Popover open={emojiOpen && !isLoading} onOpenChange={setEmojiOpen}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <PopoverTrigger asChild>
                    <Button
                      aria-label={t("Inbox.compose.emojiPicker")}
                      disabled={isLoading}
                      size="icon-sm"
                      type="button"
                      variant="secondary"
                    >
                      <Smile className="size-4" />
                    </Button>
                  </PopoverTrigger>
                </TooltipTrigger>

                <TooltipContent>{t("Inbox.compose.emojiPicker")}</TooltipContent>
              </Tooltip>

              <PopoverContent
                align="start"
                aria-label={t("Inbox.compose.emojiPicker")}
                className="w-auto p-1.5"
                onCloseAutoFocus={onEmojiCloseAutoFocus}
              >
                <div className="grid grid-cols-8 gap-0.5">
                  {COMPOSER_EMOJIS.map((emoji) => (
                    <button
                      key={emoji}
                      aria-label={emoji}
                      className="hover:bg-accent flex size-8 items-center justify-center rounded-md text-lg transition-[background-color,transform] active:scale-[0.97] motion-reduce:transition-none"
                      disabled={isLoading}
                      type="button"
                      onClick={() => insertEmoji(emoji)}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </PopoverContent>
            </Popover>

            {isEmail && (
              <Button
                disabled={isLoading}
                size="sm"
                type="button"
                variant="secondary"
                onClick={threadComposeStore.toggleCcBcc}
              >
                {t("Inbox.compose.ccBccToggle")}
              </Button>
            )}
          </div>

          <div className="flex items-stretch">
            <Button
              className="rounded-r-none pr-2.5"
              disabled={isLoading || senderUnavailable || draftConflict}
              id="inbox-reply-send"
              size="sm"
              type="submit"
              onMouseDown={isEmail ? undefined : (event) => event.preventDefault()}
            >
              {isLoading ? <ButtonSpinner className="size-4" /> : <Send className="size-4" />}

              <span>{t("Inbox.compose.send")}</span>
            </Button>

            {(!isLinkedin || !isNewThread || linkedinProduct === "classic") && (
              <DropdownMenu>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <DropdownMenuTrigger asChild>
                      <Button
                        aria-label={t("Inbox.compose.moreSendOptions")}
                        className="border-primary-foreground/20 rounded-l-none border-l px-1.5"
                        disabled={isLoading || senderUnavailable}
                        size="sm"
                        type="button"
                      >
                        <ChevronDown className="size-4" />
                      </Button>
                    </DropdownMenuTrigger>
                  </TooltipTrigger>

                  <TooltipContent>{t("Inbox.compose.moreSendOptions")}</TooltipContent>
                </Tooltip>

                <DropdownMenuContent align="end" className="min-w-40">
                  <DropdownMenuItem
                    disabled={senderUnavailable || draftConflict}
                    onSelect={() => {
                      if (!senderUnavailable && !draftConflict) runUserAction(() => threadComposeStore.saveDraft());
                    }}
                  >
                    {editingDraftId ? t("Inbox.compose.updateDraft") : t("Inbox.compose.saveDraft")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>
      </AppForm>
    );

    if (bare) return <div ref={composerRef}>{form}</div>;

    return (
      <div ref={composerRef} className="bg-background shrink-0 px-4 pt-2 pb-4">
        <div
          className={cn(
            "bg-input-background flex flex-col rounded-xl border border-input shadow-xs transition-[color,box-shadow]",
            FOCUS_FRAME_CLASS,
            FOCUS_OPENER_CLASS,
          )}
        >
          {isOpen ? (
            form
          ) : (
            <button
              ref={replyButtonRef}
              data-opener
              aria-expanded={false}
              className="group text-muted-foreground hover:text-foreground/90 flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-sm outline-none transition-colors motion-reduce:transition-none"
              id="inbox-reply-expand"
              type="button"
              onClick={(event) => {
                if (event.detail < 2) threadComposeStore.expand();
              }}
              onKeyDown={(event) => {
                if (isShortcutPress(event.nativeEvent, "save")) event.preventDefault();
              }}
            >
              <span className="truncate">
                {isEmail ? t("Inbox.compose.writeReply") : t("Inbox.compose.typeMessage")}
              </span>

              <Send
                aria-hidden
                className="text-muted-foreground/70 group-hover:text-primary ml-auto size-4 shrink-0 transition-colors motion-reduce:transition-none"
              />
            </button>
          )}
        </div>
      </div>
    );
  },
);
