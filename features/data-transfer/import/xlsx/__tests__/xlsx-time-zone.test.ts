import type { XlsxCell } from "../xlsx-workbook";

import { describe, expect, it } from "vitest";

import { xlsxTargetOptions, XLSX_SKIP_KEY } from "../xlsx-mapping";
import { xlsxTimeZones } from "../xlsx-time-zone";
import { fields, labels, model, PROJECT } from "./xlsx-fixture";

const PERSON_ZONE = "Europe/Berlin";
const RECORD_ID = "60000000-0000-4000-8000-000000000001";

const OWN_EXPORT: Array<[string, XlsxCell]> = [
  ["Created at", new Date("2026-01-02T03:04:05.000Z")],
  ["Updated at", new Date("2026-07-03T04:05:06.000Z")],
  ["Record ID", RECORD_ID],
];

function zoneOf(header: string, others: Array<[string, XlsxCell]> = [], label = fields.kickoff.label) {
  const key = `field:${fields.kickoff.id}`;
  const named = {
    ...model,
    fields: model.fields.map((field) => (field.id === fields.kickoff.id ? { ...field, label } : field)),
  };
  return xlsxTimeZones({
    model: named,
    headers: [header, ...others.map(([other]) => other)],
    rows: [{ sheetRow: 2, cells: ["2026-07-01 14:30", ...others.map(([, cell]) => cell)] }],
    mapping: [key, ...others.map(() => XLSX_SKIP_KEY)],
    options: xlsxTargetOptions(named, PROJECT, labels),
    timeZone: PERSON_ZONE,
  }).get(key);
}

describe("time zone of an imported column", () => {
  it.each([
    ["Kickoff (America/New_York)", "America/New_York"],
    ["Kickoff (America/Argentina/Buenos_Aires) ", "America/Argentina/Buenos_Aires"],
    ["Kickoff (UTC)", "UTC"],
    ["Kickoff (GMT)", "GMT"],
  ])("is the one its heading names: %s", (header, timeZone) => {
    expect(zoneOf(header)).toBe(timeZone);
    expect(zoneOf(header, OWN_EXPORT)).toBe(timeZone);
  });

  it.each(["Kickoff", "Kickoff (BST)", "Kickoff (EST)", "Kickoff (Start)", "Kickoff (Mars/Olympus)", "UTC", ""])(
    "is the one of the person who imports when the heading does not say which one is meant: %j",
    (header) => {
      expect(zoneOf(header)).toBe(PERSON_ZONE);
    },
  );

  it("does not come from a bracket that belongs to the name of the field", () => {
    expect(zoneOf("Start (UTC)", [], "Start (UTC)")).toBe(PERSON_ZONE);
    expect(zoneOf("Start (UTC) (America/New_York)", OWN_EXPORT, "Start (UTC)")).toBe("America/New_York");
    expect(zoneOf("Begin (America/New_York)", OWN_EXPORT, "Begin (America/New_York)")).toBe("UTC");
  });

  it("is UTC in our own export without one, also with columns added at its end", () => {
    expect(zoneOf("Kickoff", OWN_EXPORT)).toBe("UTC");
    expect(zoneOf("Kickoff", [...OWN_EXPORT, ["Checked by", "Ada"]])).toBe("UTC");
    expect(
      zoneOf("Kickoff", [
        ["Created at", "2026-01-02 03:04 UTC"],
        ["Updated at", "2026-07-03 04:05 UTC"],
        ["Record ID", RECORD_ID],
      ]),
    ).toBe("UTC");
  });

  it("takes a short name of a zone from our own export", () => {
    expect(zoneOf("Kickoff (CET)", OWN_EXPORT)).toBe("CET");
    expect(zoneOf("Kickoff (Start)", OWN_EXPORT)).toBe("UTC");
  });

  it("is the one of the person when only the record IDs look like ours", () => {
    expect(zoneOf("Kickoff", [["Record ID", RECORD_ID]])).toBe(PERSON_ZONE);
    expect(
      zoneOf("Kickoff", [
        ["Owner", "Ada"],
        ["Created", "2026-01-02 03:04"],
        ["Record ID", RECORD_ID],
      ]),
    ).toBe(PERSON_ZONE);
  });
});
