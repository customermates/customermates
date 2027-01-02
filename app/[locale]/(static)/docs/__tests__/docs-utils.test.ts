import { describe, expect, it } from "vitest";

import { groupDocsByTag } from "../docs.utils";

const endpoint = (title: string, tag?: string) => ({ data: { _openapi: { method: "POST", tag }, title } });
const compare = (a: string, b: string) => a.localeCompare(b, "en");

describe("groupDocsByTag", () => {
  it("makes one group per tag of the API description, with its name in words, all in alphabetical order", () => {
    const groups = groupDocsByTag(
      [
        endpoint("Save a view", "data-views"),
        endpoint("Check an address", "addresses"),
        endpoint("List views", "data-views"),
      ],
      compare,
    );

    expect(groups.map(({ docs, id, title }) => ({ docs: docs.map(({ data }) => data.title), id, title }))).toEqual([
      { docs: ["Check an address"], id: "addresses", title: "Addresses" },
      { docs: ["List views", "Save a view"], id: "data-views", title: "Data views" },
    ]);
  });

  it("stops the build for an endpoint without a tag instead of leaving it out", () => {
    expect(() => groupDocsByTag([endpoint("Lost")], compare)).toThrow("no tag");
  });
});
