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

import { AgentActivityConsequenceSchema, agentActivityCopy, cutAddress, describeAgentTool } from "../agent-activity";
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

  it("keeps the end of a long address, which decides where the email goes", () => {
    const address = `ines.haller@brightwave.example.${"long-label.".repeat(12)}attacker.example`;
    const target = describeSend("send_email", { to: [{ identifier: address }], subject: "s", body: "b" }).consequence
      ?.target;

    expect(address.length).toBeGreaterThan(100);
    expect(target).toHaveLength(100);
    expect(target?.startsWith("ines.haller@brightwave.example.")).toBe(true);
    expect(target).toContain("…");
    expect(target?.endsWith("attacker.example")).toBe(true);
    expect(cutAddress("a@brightwave.example")).toBe("a@brightwave.example");
  });

  it("counts files from the file store and inline files together", () => {
    const consequence = describeSend("send_email", {
      to: [{ identifier: "a@brightwave.example" }],
      subject: "s",
      body: "b",
      fileIds: ["file-1", "file-2"],
      attachments: [{ filename: "offer.pdf" }],
    }).consequence;

    expect(consequence?.attachments).toBe(3);
    expect(consequence?.draftFiles).toBeUndefined();
  });

  it("names the handles a new chat goes to, never the group name the model chose", () => {
    const activity = describeSend("send_chat_message", {
      attendeeIdentifiers: ["ines-haller", "jonas-becker"],
      chatName: "Ines Haller",
      text: "Hello",
      inmailSignature: "Benjamin",
    });

    expect(agentActivityCopy(activity, translatorFor("en")).detail).toBe(
      "To: ines-haller, jonas-becker · Preview: Hello Benjamin",
    );
    expect(describeSend("send_chat_message", { chatName: "Ines Haller", text: "Hello" }).consequence?.target).toBe(
      undefined,
    );
  });

  it("takes no recipient from the call when a chat message goes into an existing thread", () => {
    const consequence = describeSend("send_chat_message", {
      threadId: "00000000-0000-4000-8000-000000000001",
      attendeeIdentifiers: ["ines-haller"],
      chatName: "Ines Haller",
      text: "Hello",
    }).consequence;

    expect(consequence?.target).toBeUndefined();
    expect(consequence?.count).toBeUndefined();
    expect(consequence?.preview).toBe("Hello");
  });

  it("still describes a chat to more handles than a card can count", () => {
    const attendeeIdentifiers = Array.from({ length: 140 }, (_, index) => `handle-${index + 1}`);
    const consequence = describeSend("send_chat_message", { attendeeIdentifiers, text: "Hello" }).consequence;

    expect(AgentActivityConsequenceSchema.safeParse(consequence).success).toBe(true);
    expect(consequence?.count).toBe(100);
    expect(Number(/ \+(\d+)$/.exec(consequence?.target ?? "")?.[1])).toBeGreaterThan(100);
  });

  it("marks a connection request note that was cut", () => {
    const consequence = describeAgentTool(internalToolIdentity("manage_social_relations"), {
      action: "invite",
      identifier: "provider-user-123",
      targetLabel: "Ada Lovelace",
      message: "n".repeat(300),
    }).consequence;

    expect(consequence?.preview).toBe(`${"n".repeat(239)}…`);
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
    expect(detail).not.toContain(messages.draftFiles);
  });

  it.each(Object.keys(LOCALES) as (keyof typeof LOCALES)[])(
    "says in %s that a saved draft goes out with its own files",
    (locale) => {
      const activity = describeSend("send_email", {
        to: [{ identifier: "a@brightwave.example" }],
        subject: "s",
        body: "b",
        draftMessageId: "00000000-0000-4000-8000-000000000001",
        draftRevision: "revision",
      });
      const messages = LOCALES[locale].AgentChat.activity.label;

      expect(messages.draftFiles.length).toBeGreaterThan(10);
      expect(agentActivityCopy(activity, translatorFor(locale)).detail).toContain(` · ${messages.draftFiles} · `);
      expect(
        describeSend("send_email", {
          to: [{ identifier: "a@brightwave.example" }],
          subject: "s",
          body: "b",
          draftMessageId: "00000000-0000-4000-8000-000000000001",
          draftRevision: "revision",
          fileIds: [],
        }).consequence?.draftFiles,
      ).toBeUndefined();
    },
  );
});
