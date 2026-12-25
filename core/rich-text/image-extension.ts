import Image, { type ImageOptions } from "@tiptap/extension-image";

import { currentOrigin, rememberLoadedRemoteImage, remoteImageHost, shouldLoadImageSource } from "./remote-image";

export const IMAGE_URL_PATTERN = /^https?:\/\/\S+$/i;

const IMAGE_PATH_PATTERN = /\.(apng|avif|bmp|gif|ico|jpe?g|png|svg|tiff?|webp)(\?\S*)?$/i;

export function isImageUrl(value: string): boolean {
  const candidate = value.trim();
  return IMAGE_URL_PATTERN.test(candidate) && IMAGE_PATH_PATTERN.test(candidate);
}

export function isSafeLinkHref(value: string): boolean {
  return IMAGE_URL_PATTERN.test(value.trim());
}

export function findPastedImageUrl(clipboard: DataTransfer | null): string | null {
  if (!clipboard) return null;

  const uriList = clipboard
    .getData("text/uri-list")
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line && !line.startsWith("#"));
  if (uriList && isImageUrl(uriList)) return uriList;

  const plain = clipboard.getData("text/plain").trim();
  if (plain && isImageUrl(plain)) return plain;

  return null;
}

type ImageWithLinkFallbackOptions = ImageOptions & {
  loadRemoteImageLabel: (host: string) => string;
};

export const ImageWithLinkFallback = Image.extend<ImageWithLinkFallbackOptions>({
  addOptions() {
    return {
      ...(this.parent?.() as ImageOptions),
      loadRemoteImageLabel: (host: string) => host,
    };
  },

  addNodeView() {
    const { loadRemoteImageLabel } = this.options;

    return ({ node }) => {
      const src = (node.attrs.src as string) || "";
      const alt = (node.attrs.alt as string) || "";
      const title = (node.attrs.title as string) || "";

      const dom = document.createElement("span");
      dom.className = "editor-image";

      if (shouldLoadImageSource(src, currentOrigin())) {
        dom.appendChild(createImage(dom, src, alt, title));
        return { dom };
      }

      const button = document.createElement("button");
      button.type = "button";
      button.className = "editor-image-remote";
      button.dataset.remoteImage = "";
      button.textContent = loadRemoteImageLabel(remoteImageHost(src));
      if (alt) button.title = alt;
      button.addEventListener("click", () => {
        rememberLoadedRemoteImage(src);
        dom.replaceChildren(createImage(dom, src, alt, title));
      });
      dom.appendChild(button);

      return {
        dom,
        stopEvent: (event: Event) => event.target instanceof Node && button.contains(event.target),
      };
    };
  },
});

function createImage(dom: HTMLElement, src: string, alt: string, title: string): HTMLImageElement {
  const image = document.createElement("img");
  image.src = src;
  if (alt) image.alt = alt;
  if (title) image.title = title;

  image.addEventListener("error", () => {
    const label = alt || src;

    if (!isSafeLinkHref(src)) {
      const inert = document.createElement("span");
      inert.className = "editor-image-fallback";
      inert.textContent = label;
      dom.replaceChildren(inert);
      return;
    }

    const fallback = document.createElement("a");
    fallback.className = "editor-image-fallback";
    fallback.href = src;
    fallback.rel = "noreferrer noopener";
    fallback.target = "_blank";
    fallback.textContent = label;
    dom.replaceChildren(fallback);
  });

  return image;
}
