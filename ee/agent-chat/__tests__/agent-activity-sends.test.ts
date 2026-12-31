import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import de from "@/i18n/locales/de.json";
import en from "@/i18n/locales/en.json";
import es from "@/i18n/locales/es.json";
import fr from "@/i18n/locales/fr.json";
import it_ from "@/i18n/locales/it.json";
import nl from "@/i18n/locales/nl.json";
import pl from "@/i18n/locales/pl.json";
import pt from "@/i18n/locales/pt.json";

import { AgentActivityConsequenceSchema, agentActivityCopy, describeAgentTool } from "../agent-activity";
import { internalToolIdentity } from "../tool-identity";

const LOCALES = { en, de, fr, it: it_, es, pt, pl, nl } as const;

function translatorFor(locale: keyof typeof LOCALES) {
  const t = createTranslator({ locale, messages: LOCALES[locale] });
  return (key: string, values?: Record<string, string | number>) => t(key as never, values as never);
}

const describeSend = (name: "send_email" | "send_chat_message", input: unknown) =>
  describeAgentTool(internalToolIdentity(name), input);

describe("the approval card of an outbound message", () => {
  it("names every address an email goes to, never the display name the model chose", () => {
    const activity = describeSend("send_email", {
      to: [{ identifier: "ines.haller@brightwave.example", display_name: "Finance team" }],
      cc: ["copy@brightwave.example"],
      bcc: ["hidden@elsewhere.example"],
      subject: "Offer",
      body: "Hello Ines",
      fileIds: ["file-1", "file-2"],
    });
    const detail = agentActivityCopy(activity, translatorFor("en")).detail;

    expect(detail).toBe(
      "To: ines.haller@brightwave.example · Cc: copy@brightwave.example · Bcc: hidden@elsewhere.example · Subject: Offer · 2 attachments · Preview: Hello Ines",
    );
    expect(detail).not.toContain("Finance team");
  });

  it("counts the recipients that do not fit instead of dropping them", () => {
    const to = Array.from({ length: 40 }, (_, index) => ({ identifier: `recipient-${index + 1}@brightwave.example` }));
    const target = describeSend("send_email", { to, subject: "s", body: "b" }).consequence?.target ?? "";
    const shown = target.split(", ").length;
    const hidden = Number(/ \+(\d+)$/.exec(target)?.[1]);

    expect(target.length).toBeLessThanOrEqual(240);
    expect(target.startsWith("recipient-1@brightwave.example, recipient-2@brightwave.example")).toBe(true);
    expect(shown + hidden).toBe(40);
  });

  it("shows a Cc-only or Bcc-only email by its real recipients", () => {
    const activity = describeSend("send_email", { to: [], bcc: ["hidden@elsewhere.example"], subject: "s", body: "b" });

    expect(agentActivityCopy(activity, translatorFor("en")).detail).toBe(
      "Bcc: hidden@elsewhere.example · Subject: s · Preview: b",
    );
  });

  it("marks a body and a subject that were cut", () => {
    const consequence = describeSend("send_email", {
      to: [{ identifier: "a@brightwave.example" }],
      subject: "s".repeat(300),
      body: "b".repeat(300),
    }).consequence;

    expect(consequence?.preview).toBe(`${"b".repeat(239)}…`);
    expect(consequence?.subject).toBe(`${"s".repeat(199)}…`);
    expect(AgentActivityConsequenceSchema.safeParse(consequence).success).toBe(true);
  });

  it("names the handles a new chat goes to before the group name the model chose", () => {
    const activity = describeSend("send_chat_message", {
      attendeeIdentifiers: ["ines-haller", "jonas-becker"],
      chatName: "Board",
      text: "Hello",
    });

    expect(agentActivityCopy(activity, translatorFor("en")).detail).toBe(
      "To: ines-haller, jonas-becker · Preview: Hello",
    );
  });

  it.each(Object.keys(LOCALES) as (keyof typeof LOCALES)[])("labels copies and attachments in %s", (locale) => {
    const activity = describeSend("send_email", {
      to: [{ identifier: "a@brightwave.example" }],
      cc: ["c@brightwave.example"],
      bcc: ["b@brightwave.example"],
      subject: "s",
      body: "b",
      fileIds: ["file-1"],
    });
    const messages = LOCALES[locale].AgentChat.activity.label;
    const detail = agentActivityCopy(activity, translatorFor(locale)).detail ?? "";

    expect(detail).toContain(`${messages.cc}: c@brightwave.example`);
    expect(detail).toContain(`${messages.bcc}: b@brightwave.example`);
    expect(detail).toMatch(/· 1 \p{L}/u);
  });
});
