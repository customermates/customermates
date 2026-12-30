import { describe, expect, it } from "vitest";

import { suggestListPlural } from "../list-plural";

describe("list plural suggestions", () => {
  it.each([
    ["Deal", "en", "Deals"],
    ["Company", "en", "Companies"],
    ["Status", "en", "Statuses"],
    ["Line item", "en", "Line items"],
    ["Kontakt", "de", "Kontakte"],
    ["Firma", "de", "Firmen"],
    ["Rechnung", "de", "Rechnungen"],
    ["Aufgabe", "de", "Aufgaben"],
    ["Termin", "de", "Termine"],
    ["Cliente", "es", "Clientes"],
    ["Oportunidad", "es", "Oportunidades"],
    ["Contact", "fr", "Contacts"],
    ["Bureau", "fr", "Bureaux"],
    ["Contatto", "it", "Contatti"],
    ["Azienda", "it", "Aziende"],
    ["Negócio", "pt", "Negócios"],
    ["Organização", "pt", "Organizações"],
    ["Fornecedor", "pt", "Fornecedores"],
    ["Viagem", "pt", "Viagens"],
    ["Canal", "pt", "Canais"],
    ["Imóvel", "pt", "Imóveis"],
    ["Papel", "pt", "Papéis"],
    ["Perfil", "pt", "Perfis"],
    ["Mão", "pt", "Mãos"],
    ["CONTRATO", "pt", "CONTRATOS"],
    ["E-mail", "pt", "E-mails"],
    ["Deal", "pt", "Deals"],
    ["Nota fiscal", "pt", "Nota fiscal"],
    ["Doradca", "pl", "Doradcy"],
    ["Handlowiec", "pl", "Handlowcy"],
    ["Kontrahent", "pl", "Kontrahenci"],
    ["Procent", "pl", "Procenty"],
    ["Lek", "pl", "Leki"],
    ["Dzień", "pl", "Dzień"],
    ["Umowa serwisowa", "pl", "Umowa serwisowa"],
    ["Dostawca", "pl", "Dostawcy"],
    ["Rachunek", "pl", "Rachunki"],
    ["Zespół", "pl", "Zespoły"],
    ["Pracownik", "pl", "Pracownicy"],
    ["Załącznik", "pl", "Załączniki"],
    ["Partner", "pl", "Partnerzy"],
    ["Projekt", "pl", "Projekty"],
    ["Faktura", "pl", "Faktury"],
    ["Organizacja", "pl", "Organizacje"],
    ["Zadanie", "pl", "Zadania"],
    ["Klient", "pl", "Klienci"],
    ["Dokument", "pl", "Dokumenty"],
    ["Szansa sprzedaży", "pl", "Szansa sprzedaży"],
    ["Klant", "nl", "Klanten"],
    ["Taak", "nl", "Taken"],
    ["Factuur", "nl", "Facturen"],
    ["Organisatie", "nl", "Organisaties"],
    ["Leverancier", "nl", "Leveranciers"],
    ["Deal", "nl", "Deals"],
    ["Team", "nl", "Teams"],
    ["E-mail", "nl", "E-mails"],
    ["Bedrijf", "nl", "Bedrijven"],
    ["Budget", "nl", "Budgetten"],
    ["Idee", "nl", "Ideeën"],
    ["Kans", "nl", "Kansen"],
    ["Voorstel", "nl", "Voorstellen"],
    ["Adviseur", "nl", "Adviseurs"],
    ["Restaurant", "nl", "Restaurants"],
    ["Systeem", "nl", "Systemen"],
    ["Onderdeel", "nl", "Onderdelen"],
    ["Projects", "en", "Projects"],
    ["Delegated records", "en", "Delegated records"],
    ["Process", "en", "Processes"],
    ["Firmen", "de", "Firmen"],
  ])("suggests %s → %s in %s", (name, locale, plural) => {
    expect(suggestListPlural(name, locale)).toBe(plural);
  });

  it("keeps names that do not end in a word", () => {
    expect(suggestListPlural("Q3 2026", "en")).toBe("Q3 2026");
  });

  it.each(["Projects 1a2b3c4d", "Projects abc12def", "Project Q3", "Kontakte 2026b"])(
    "keeps %s whose last word mixes letters and digits",
    (name) => {
      expect(suggestListPlural(name, name.startsWith("Kontakte") ? "de" : "en")).toBe(name);
    },
  );
});
