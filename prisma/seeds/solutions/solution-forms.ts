import type { SolutionDataLocale } from "@/core/solutions/solution-catalog";
import type { PublicFormConfig } from "@/features/public-form/public-form.schema";
import type { RecordModel } from "@/features/records/record-model.schema";

import type { Prisma, PrismaClient } from "@/generated/prisma";

import { presetId } from "@/features/records/crm-preset";

import { workspaceFixtureId } from "../helpers";
import { storyMoment } from "../timeline";
import type { SolutionContent } from "./define-solution";
import { PLATFORM_ID_GROUPS } from "./solution-platform";
import type { SolutionWorkspace } from "./solution-workspaces";

type FormStrings = {
  name: string;
  title: (company: string) => string;
  description: string;
  submitLabel: string;
  nameQuestion: string;
  notesQuestion: string;
  notesHelp: string;
  emailLabel: string;
  nameLabel: string;
  consent: (company: string) => string;
  success: string;
};

const FORM_STRINGS: Record<SolutionDataLocale, FormStrings> = {
  en: {
    name: "Website enquiry",
    title: (company) => `Tell ${company} what you need`,
    description: "We reply within one working day with a first idea and a time for a call.",
    submitLabel: "Send enquiry",
    nameQuestion: "Company or project",
    notesQuestion: "What can we help with?",
    notesHelp: "A few words on what you need and by when.",
    emailLabel: "Work email",
    nameLabel: "Your first name",
    consent: (company) => `${company} may store my details to answer this enquiry.`,
    success: "Thank you, we will be in touch within one working day.",
  },
  de: {
    name: "Anfrage über die Website",
    title: (company) => `Schreib ${company}, was du brauchst`,
    description: "Wir melden uns innerhalb eines Werktags mit einer ersten Idee und einem Terminvorschlag.",
    submitLabel: "Anfrage senden",
    nameQuestion: "Firma oder Projekt",
    notesQuestion: "Wobei können wir helfen?",
    notesHelp: "Ein paar Worte dazu, was du brauchst und bis wann.",
    emailLabel: "Geschäftliche E-Mail",
    nameLabel: "Dein Vorname",
    consent: (company) => `${company} darf meine Angaben speichern, um diese Anfrage zu beantworten.`,
    success: "Danke, wir melden uns innerhalb eines Werktags.",
  },
  es: {
    name: "Consulta desde la web",
    title: (company) => `Cuéntale a ${company} qué necesitas`,
    description: "Respondemos en un día laborable con una primera idea y una propuesta de llamada.",
    submitLabel: "Enviar consulta",
    nameQuestion: "Empresa o proyecto",
    notesQuestion: "¿En qué podemos ayudarte?",
    notesHelp: "Unas palabras sobre lo que necesitas y para cuándo.",
    emailLabel: "Correo del trabajo",
    nameLabel: "Tu nombre",
    consent: (company) => `${company} puede guardar mis datos para responder a esta consulta.`,
    success: "Gracias, te responderemos en un día laborable.",
  },
  pt: {
    name: "Contato pelo site",
    title: (company) => `Conte para a ${company} do que você precisa`,
    description: "Respondemos em até um dia útil com uma primeira ideia e um horário para conversar.",
    submitLabel: "Enviar pedido",
    nameQuestion: "Empresa ou projeto",
    notesQuestion: "Como podemos ajudar?",
    notesHelp: "Algumas palavras sobre o que você precisa e até quando.",
    emailLabel: "E-mail de trabalho",
    nameLabel: "Seu primeiro nome",
    consent: (company) => `A ${company} pode guardar meus dados para responder a este pedido.`,
    success: "Obrigado, entraremos em contato em até um dia útil.",
  },
  pl: {
    name: "Zapytanie ze strony",
    title: (company) => `Napisz do ${company}, czego potrzebujesz`,
    description: "Odpowiadamy w ciągu jednego dnia roboczego z pierwszym pomysłem i terminem rozmowy.",
    submitLabel: "Wyślij zapytanie",
    nameQuestion: "Firma lub projekt",
    notesQuestion: "W czym możemy pomóc?",
    notesHelp: "Kilka słów o tym, czego potrzebujesz i na kiedy.",
    emailLabel: "Służbowy e-mail",
    nameLabel: "Twoje imię",
    consent: (company) => `${company} może przechowywać moje dane, aby odpowiedzieć na to zapytanie.`,
    success: "Dziękujemy, odezwiemy się w ciągu jednego dnia roboczego.",
  },
  nl: {
    name: "Aanvraag via de website",
    title: (company) => `Vertel ${company} wat je nodig hebt`,
    description: "We reageren binnen één werkdag met een eerste idee en een moment om te bellen.",
    submitLabel: "Aanvraag versturen",
    nameQuestion: "Bedrijf of project",
    notesQuestion: "Waarmee kunnen we helpen?",
    notesHelp: "Een paar woorden over wat je nodig hebt en wanneer.",
    emailLabel: "Zakelijk e-mailadres",
    nameLabel: "Je voornaam",
    consent: (company) => `${company} mag mijn gegevens bewaren om deze aanvraag te beantwoorden.`,
    success: "Bedankt, we nemen binnen één werkdag contact op.",
  },
};

export type SolutionExampleForm = {
  id: string;
  typeId: string;
  name: string;
  createdById: string;
  config: PublicFormConfig;
  createdAt: Date;
};

function exampleDomain(companyName: string): string {
  const slug = companyName
    .normalize("NFKD")
    .replace(/[̀-ͯ]/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-|-$/gu, "");
  return `${slug || "company"}.example`;
}

/**
 * The website enquiry form of a demo workspace without the team fixtures: the deals list with the contact linked, in
 * the workspace's language, created by its admin so the public link opens. The team workspace keeps its own form
 * with submissions in the platform fixtures.
 */
export function buildSolutionExampleForm(
  workspace: SolutionWorkspace,
  content: SolutionContent,
  model: RecordModel,
): SolutionExampleForm {
  const id = (key: string) => presetId(workspace.companyId, key);
  const field = (key: string) => {
    const fieldId = id(key);
    if (!model.fields.some((candidate) => candidate.id === fieldId))
      throw new Error(`${workspace.slug}: the example form needs the field ${key}`);
    return fieldId;
  };
  const relationshipId = id("deal.contacts");
  if (!model.relationships.some((candidate) => candidate.id === relationshipId))
    throw new Error(`${workspace.slug}: the example form needs the relationship deal.contacts`);
  const strings = FORM_STRINGS[workspace.locale];
  const company = content.companyName;

  return {
    id: workspaceFixtureId(PLATFORM_ID_GROUPS.form, workspace.tag, 1),
    typeId: id("deal"),
    name: strings.name,
    createdById: workspace.memberId,
    createdAt: storyMoment(40),
    config: {
      title: strings.title(company),
      description: strings.description,
      submitLabel: strings.submitLabel,
      fields: [
        { fieldId: field("deal.name"), label: strings.nameQuestion, helpText: null, required: true },
        { fieldId: field("deal.notes"), label: strings.notesQuestion, helpText: strings.notesHelp, required: true },
      ],
      person: {
        typeId: id("contact"),
        relationshipId,
        emailLabel: strings.emailLabel,
        nameLabel: strings.nameLabel,
        nameFieldId: field("contact.firstName"),
      },
      consent: { text: strings.consent(company), privacyUrl: `https://${exampleDomain(company)}/privacy` },
      success: { message: strings.success, redirectUrl: null },
      locale: workspace.locale,
    },
  };
}

/** Writes the example form unless the deals list already has another form, and removes retired example forms. */
export async function seedSolutionExampleForm(
  prisma: PrismaClient,
  workspace: SolutionWorkspace,
  form: SolutionExampleForm,
) {
  const { companyId, tag } = workspace;
  const foreignForm = await prisma.publicForm.findFirst({
    where: { companyId, typeId: form.typeId, id: { not: form.id } },
    select: { id: true },
  });
  if (!foreignForm) {
    const row = {
      companyId,
      typeId: form.typeId,
      name: form.name,
      createdById: form.createdById,
      enabled: true,
      config: form.config as Prisma.InputJsonValue,
      consentVersion: 1,
      createdAt: form.createdAt,
      updatedAt: form.createdAt,
    } satisfies Prisma.PublicFormUncheckedCreateInput;
    await prisma.publicForm.upsert({
      where: { id: form.id },
      update: row,
      create: { id: form.id, ...row, submissionCount: 0, lastSubmittedAt: null },
    });
  }
  await prisma.publicForm.deleteMany({
    where: {
      companyId,
      id: { startsWith: `${PLATFORM_ID_GROUPS.form}-${tag}-`, notIn: foreignForm ? [] : [form.id] },
    },
  });
}
