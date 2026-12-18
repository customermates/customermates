export type StyleguideChapterId = "overview" | "foundations" | "building-blocks" | "patterns" | "visuals";

export type StyleguideSection = {
  id: string;
  label: string;
};

export type StyleguideChapter = {
  description: string;
  href: string;
  id: StyleguideChapterId;
  label: string;
  sections: readonly StyleguideSection[];
  title: string;
};

export const STYLEGUIDE_CHAPTERS = [
  {
    description:
      "How Customermates looks, moves and sells: the principles taken from Attio, Linear and Apple, the one colour rule and the selling checklist every page passes.",
    href: "/styleguide",
    id: "overview",
    label: "Overview",
    sections: [
      { id: "principles", label: "Principles" },
      { id: "references", label: "What we take from each reference" },
      { id: "selling", label: "Selling checklist" },
      { id: "decision-tree", label: "Visual decision tree" },
      { id: "chapter-map", label: "Chapter map" },
    ],
    title: "Customermates design system",
  },
  {
    description: "The tokens, type scale, depth, motion and responsive rules shared by every public page.",
    href: "/styleguide/foundations",
    id: "foundations",
    label: "Foundations",
    sections: [
      { id: "surfaces", label: "Surfaces" },
      { id: "edges-washes", label: "Edges and washes" },
      { id: "signals", label: "Ink and signal colours" },
      { id: "typography", label: "Type scale" },
      { id: "geometry", label: "Geometry" },
      { id: "depth", label: "Depth" },
      { id: "glass", label: "Glass and floating surfaces" },
      { id: "product-framing", label: "Product framing" },
      { id: "motion-rules", label: "Motion" },
      { id: "responsive", label: "Responsive rules" },
      { id: "prohibitions", label: "Global prohibitions" },
    ],
    title: "Foundations",
  },
  {
    description:
      "The reusable pieces every page is built from, shown live: buttons, headers, heroes, cards, badges, chips, links, the closing panel, the product film and the use-case cards.",
    href: "/styleguide/building-blocks",
    id: "building-blocks",
    label: "Building blocks",
    sections: [
      { id: "buttons", label: "Buttons" },
      { id: "section-header", label: "Section header" },
      { id: "hero", label: "Hero" },
      { id: "cards", label: "Cards" },
      { id: "badges-chips", label: "Badges and chips" },
      { id: "links", label: "Links and icon tiles" },
      { id: "closing", label: "Closing panel" },
      { id: "film", label: "Product film" },
      { id: "use-cases", label: "Ways you can use it" },
      { id: "signature-visuals", label: "Signature visuals" },
      { id: "landing-sections", label: "Landing sections" },
      { id: "landing-steps", label: "Landing steps" },
    ],
    title: "Building blocks",
  },
  {
    description:
      "Eleven reusable section shapes, shown without artwork so their structure and collapse behaviour stay legible.",
    href: "/styleguide/patterns",
    id: "patterns",
    label: "Patterns",
    sections: [
      { id: "S-01", label: "S-01 Feature pair" },
      { id: "S-02", label: "S-02 Capability grid" },
      { id: "S-03", label: "S-03 Split, media trailing" },
      { id: "S-04", label: "S-04 Split, media leading" },
      { id: "S-05", label: "S-05 Proof rail" },
      { id: "S-06", label: "S-06 Two-column verdict" },
      { id: "S-07", label: "S-07 Channel strip" },
      { id: "S-08", label: "S-08 Numbered sequence" },
      { id: "S-09", label: "S-09 Pull quote" },
      { id: "S-10", label: "S-10 Product proof" },
      { id: "S-11", label: "S-11 Closing panel" },
    ],
    title: "Section patterns",
  },
  {
    description:
      "The authenticity families, validated brief contract, semantic pathways, calibrated golden benchmarks and the profile hero recipe.",
    href: "/styleguide/visuals",
    id: "visuals",
    label: "Visuals",
    sections: [
      { id: "families", label: "Authenticity families" },
      { id: "machine-contract", label: "Machine contract" },
      { id: "connection-geometry", label: "Connection geometry" },
      { id: "goldens", label: "Semantic goldens" },
      { id: "responsive-benchmark", label: "Responsive benchmark" },
      { id: "profile-heroes", label: "Profile heroes" },
      { id: "product-stills", label: "Product stills" },
      { id: "failures", label: "Failure examples" },
    ],
    title: "Visuals",
  },
] as const satisfies readonly StyleguideChapter[];

export function getStyleguideChapter(id: StyleguideChapterId): StyleguideChapter {
  const chapter = STYLEGUIDE_CHAPTERS.find((entry) => entry.id === id);

  if (!chapter) throw new Error(`Unknown style guide chapter: ${id}`);

  return chapter;
}
