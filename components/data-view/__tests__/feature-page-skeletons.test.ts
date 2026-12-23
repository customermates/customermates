import type { ComponentType } from "react";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { RolesPageSkeleton } from "@/app/[locale]/(protected)/w/[workspace]/settings/(workspace)/components/role/roles-page-skeleton";
import { MembersPageSkeleton } from "@/app/[locale]/(protected)/w/[workspace]/settings/(workspace)/components/user/members-page-skeleton";
import { WebhookDeliveriesPageSkeleton } from "@/app/[locale]/(protected)/w/[workspace]/settings/(workspace)/components/webhook/webhook-deliveries-page-skeleton";
import { WebhooksPageSkeleton } from "@/app/[locale]/(protected)/w/[workspace]/settings/(workspace)/components/webhook/webhooks-page-skeleton";
import { AutomationsPageSkeleton } from "@/app/[locale]/(protected)/w/[workspace]/automations/components/automations-page-skeleton";
import { TrashPageSkeleton } from "@/app/[locale]/(protected)/w/[workspace]/trash/components/trash-page-skeleton";
import { IncomingWebhooksPageSkeleton } from "@/components/incoming-webhook/incoming-webhooks-page-skeleton";

import { RecordsPageSkeleton } from "@/app/[locale]/(protected)/w/[workspace]/records/[typeId]/components/records-page-skeleton";
import { DataViewSkeleton } from "../data-view-skeleton";
import type { DataViewView } from "../data-view-state";

type Skeleton = ComponentType<{ animated?: boolean; view?: DataViewView }>;

const CASES: Array<[string, Skeleton, string, string]> = [
  ["records", RecordsPageSkeleton, "entity", "text"],
  ["members", MembersPageSkeleton, "member", "avatar"],
  ["roles", RolesPageSkeleton, "plain", "text"],
  ["webhooks", WebhooksPageSkeleton, "plain", "text"],
  ["webhook-deliveries", WebhookDeliveriesPageSkeleton, "plain", "text"],
  ["incoming-webhooks", IncomingWebhooksPageSkeleton, "plain", "text"],
  ["automations", AutomationsPageSkeleton, "plain", "text"],
];

const PHONE_ROWS: Array<[string, Skeleton]> = [
  ["members", MembersPageSkeleton],
  ["roles", RolesPageSkeleton],
  ["webhooks", WebhooksPageSkeleton],
  ["webhook-deliveries", WebhookDeliveriesPageSkeleton],
  ["incoming-webhooks", IncomingWebhooksPageSkeleton],
  ["automations", AutomationsPageSkeleton],
  ["trash", TrashPageSkeleton],
];

const classesOf = (html: string, owner: string) =>
  new RegExp(`class="([^"]*)" data-skeleton-scroll-owner="${owner}"`, "u").exec(html)?.[1].split(" ");

describe("feature-owned collection skeletons", () => {
  it.each(CASES)("binds %s to its table and board identity geometry", (name, SkeletonComponent, table, identity) => {
    const tableHtml = renderToStaticMarkup(createElement(SkeletonComponent));
    const boardHtml = renderToStaticMarkup(createElement(SkeletonComponent, { view: "board" }));

    expect(tableHtml).toContain(`data-${name}-page-skeleton="true"`);
    expect(tableHtml).toContain('data-skeleton-view="table"');
    expect(tableHtml).toContain(`data-skeleton-variant="${table}"`);
    expect(boardHtml).toContain('data-skeleton-view="board"');
    expect(boardHtml).toContain(`data-skeleton-variant="${identity}"`);
  });

  it.each(CASES)("keeps the %s empty background static", (_name, SkeletonComponent) => {
    const html = renderToStaticMarkup(createElement(SkeletonComponent, { animated: false }));

    expect(html).toContain('data-page-skeleton-empty="true"');
    expect(html).not.toContain("data-page-skeleton-loading");
    expect(html).not.toContain("animate-pulse");
  });

  it.each(PHONE_ROWS)("draws %s as rows on a phone and as a table where there is room", (_name, SkeletonComponent) => {
    const html = renderToStaticMarkup(createElement(SkeletonComponent));

    expect(classesOf(html, "rows")).toContain("sm:hidden");
    expect(classesOf(html, "table")).toContain("max-sm:hidden");
  });

  it("draws the record calendar skeleton as a month grid without pagination", () => {
    const html = renderToStaticMarkup(createElement(RecordsPageSkeleton, { view: "calendar" }));

    expect(html).toContain('data-skeleton-view="calendar"');
    expect(html).toContain('data-skeleton-variant="calendar"');
    expect(html).toContain('data-skeleton-scroll-owner="calendar"');
    expect(html.match(/border-r border-b p-1\.5/g)).toHaveLength(35);
    expect(html).toContain("data-skeleton-toolbar");
    expect(html).not.toContain("data-skeleton-pagination");
  });

  it("draws only the month grid behind an empty calendar whose own bar is already there", () => {
    const html = renderToStaticMarkup(
      createElement(DataViewSkeleton, { animated: false, spec: { toolbar: false, view: "calendar" } }),
    );

    expect(html).toContain('data-page-skeleton-empty="true"');
    expect(html.match(/border-r border-b p-1\.5/g)).toHaveLength(35);
    expect(html).not.toContain("data-skeleton-toolbar");
  });
});
