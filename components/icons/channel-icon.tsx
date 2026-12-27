import type { ComponentProps } from "react";

import { useTranslations } from "next-intl";
import Image from "next/image";

type ChannelIconProps = Omit<ComponentProps<typeof Image>, "alt" | "src" | "width" | "height"> & {
  size?: number;
};

function ChannelImage({ size = 24, ...props }: ChannelIconProps & { alt: string; src: string }) {
  return <Image draggable={false} height={size} width={size} {...props} />;
}

function makeChannelIcon(src: string, alt: string) {
  const Component = (props: ChannelIconProps) => <ChannelImage alt={alt} src={src} {...props} />;
  Component.displayName = `ChannelIcon(${alt})`;
  return Component;
}

export const Linkedin = makeChannelIcon("/icons/channels/linkedin.svg", "LinkedIn");
export const Instagram = makeChannelIcon("/icons/channels/instagram.svg", "Instagram");
export const Whatsapp = makeChannelIcon("/icons/channels/whatsapp.svg", "WhatsApp");
export const Telegram = makeChannelIcon("/icons/channels/telegram.svg", "Telegram");
export const Google = makeChannelIcon("/icons/channels/google.svg", "Gmail");
export const Outlook = makeChannelIcon("/icons/channels/outlook.svg", "Outlook");
export const Mail = makeChannelIcon("/icons/channels/mail.svg", "IMAP");
export const Messenger = makeChannelIcon("/icons/channels/messenger.svg", "Messenger");

export function Phone(props: ChannelIconProps) {
  const t = useTranslations();
  return <ChannelImage alt={t("Common.providers.phone")} src="/icons/channels/phone.svg" {...props} />;
}
