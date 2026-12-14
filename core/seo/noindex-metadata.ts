import type { Metadata } from "next";

export const NOINDEX_NOFOLLOW_METADATA = {
  robots: {
    follow: false,
    index: false,
    nocache: true,
  },
} as const satisfies Metadata;

export const NOINDEX_FOLLOW_ROBOTS = { follow: true, index: false } as const satisfies Metadata["robots"];
