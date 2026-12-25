import type { RecordAddressPart } from "@/features/records/record-address-value";

const PHONE_WORDS = [
  "phone",
  "phonenumber",
  "telephone",
  "telefon",
  "telefonnummer",
  "telefono",
  "mobile",
  "mobil",
  "mobilnummer",
  "handy",
  "cellphone",
  "cellulare",
  "movil",
];

const EMAIL_WORDS = ["email", "emailaddress", "mail", "emailadresse", "correo", "courriel"];

export const CHANNEL_WORDS = [
  ...PHONE_WORDS,
  ...EMAIL_WORDS,
  "contactdetails",
  "kontaktdaten",
  "datosdecontacto",
  "coordonnees",
  "recapiti",
];

export const NAME_WORDS = ["name", "nom", "nombre", "nome", "naam", "nazwa"];

export const FIRST_NAME_WORDS = [
  "firstname",
  "givenname",
  "forename",
  "vorname",
  "prenom",
  "nombre",
  "nome",
  "voornaam",
  "imie",
  "primeironome",
];

export const LAST_NAME_WORDS = [
  "lastname",
  "surname",
  "familyname",
  "nachname",
  "familienname",
  "zuname",
  "nom",
  "nomdefamille",
  "apellido",
  "cognome",
  "achternaam",
  "nazwisko",
  "sobrenome",
  "apelido",
];

export const FULL_NAME_WORDS = [
  "fullname",
  "firstandlastname",
  "firstnamelastname",
  "lastnamefirstname",
  "vollstandigername",
  "vorundnachname",
  "vornamenachname",
  "nachnamevorname",
  "vornamename",
  "namevorname",
  "nomcomplet",
  "nometprenom",
  "nomprenom",
  "prenomnom",
  "nombrecompleto",
  "nombreyapellidos",
  "nomecompleto",
  "nomeecognome",
  "nomeesobrenome",
  "volledigenaam",
  "voorenachternaam",
  "imieinazwisko",
];

export const PERSON_NAME_WORDS = ["name", "naam", ...FULL_NAME_WORDS];

export const TITLE_WORDS = ["title", "titel", "titre", "titolo", "titulo"];

const PEOPLE_WORDS = [
  "contact",
  "contactperson",
  "person",
  "people",
  "kontakt",
  "kontakte",
  "kontaktperson",
  "personen",
  "ansprechpartner",
  "ansprechpartnerin",
  "personne",
  "interlocuteur",
  "contacto",
  "persona",
  "personadecontacto",
  "personasdecontacto",
  "contatto",
  "contatti",
  "persone",
  "referente",
  "referenti",
  "contacten",
  "contactpersoon",
  "contactpersonen",
  "persoon",
  "kontakty",
  "osoba",
  "osoby",
  "osobakontaktowa",
  "osobykontaktowe",
  "contato",
  "pessoa",
];

const DEAL_WORDS = [
  "deal",
  "opportunity",
  "abschluss",
  "abschlusse",
  "verkaufschance",
  "verkaufschancen",
  "affaire",
  "opportunite",
  "oportunidad",
  "oportunidade",
  "trattativa",
  "trattative",
  "opportunita",
  "kans",
  "kansen",
  "szansasprzedazy",
  "szansesprzedazy",
  "negocio",
];

export const COMPANY_WORDS = [
  "company",
  "organization",
  "organisation",
  "account",
  "business",
  "businesses",
  "employer",
  "firma",
  "firmen",
  "unternehmen",
  "organisationen",
  "betrieb",
  "betriebe",
  "arbeitgeber",
  "entreprise",
  "societe",
  "raisonsociale",
  "empresa",
  "compania",
  "organizacion",
  "organizaciones",
  "razonsocial",
  "azienda",
  "aziende",
  "societa",
  "organizzazione",
  "organizzazioni",
  "ragionesociale",
  "bedrijf",
  "bedrijven",
  "organisatie",
  "werkgever",
  "firmy",
  "organizacja",
  "organizacje",
  "przedsiebiorstwo",
  "organizacao",
  "organizacoes",
  "razaosocial",
];

const CUSTOMER_WORDS = [
  "client",
  "customer",
  "kunde",
  "kunden",
  "klient",
  "klienten",
  "mandant",
  "mandanten",
  "auftraggeber",
  "cliente",
  "clienti",
  "klant",
  "klanten",
  "opdrachtgever",
  "klienci",
];

const SUPPLIER_WORDS = [
  "supplier",
  "vendor",
  "partner",
  "lieferant",
  "lieferanten",
  "fournisseur",
  "partenaire",
  "proveedor",
  "proveedores",
  "fornitore",
  "fornitori",
  "leverancier",
  "dostawca",
  "dostawcy",
  "partnerzy",
  "fornecedor",
  "fornecedores",
];

const SERVICE_WORDS = [
  "service",
  "product",
  "leistung",
  "leistungen",
  "produkt",
  "produkte",
  "servicio",
  "servizio",
  "servizi",
];

const TASK_WORDS = ["task", "todo", "aufgabe", "aufgaben", "tarea", "attivita", "tache"];

const LIST_GROUPS = [
  PEOPLE_WORDS,
  DEAL_WORDS,
  COMPANY_WORDS,
  CUSTOMER_WORDS,
  SUPPLIER_WORDS,
  SERVICE_WORDS,
  TASK_WORDS,
];

const SYNONYM_GROUPS = [
  ["amount", "price", "value", "betrag", "preis", "montant", "importe", "prezzo"],
  FIRST_NAME_WORDS,
  LAST_NAME_WORDS,
  ["name", ...TITLE_WORDS],
  ["notes", "note", "description", "comments", "notizen", "beschreibung", "descripcion", "descrizione"],
  ...LIST_GROUPS,
  EMAIL_WORDS,
  PHONE_WORDS,
  ["website", "url", "homepage", "webseite", "sitioweb", "siteweb", "sitoweb"],
  ["stage", "phase", "status", "etape", "etapa", "fase"],
];

export const ASSIGNED_WORDS = [
  "assigned",
  "assignedto",
  "owner",
  "assignee",
  "zugewiesen",
  "verantwortlich",
  "asignado",
  "assigne",
  "assignea",
  "attribuea",
  "assegnato",
];

export const RECORD_ID_WORDS = [
  "recordid",
  "datensatzid",
  "iddelregistro",
  "iddelenregistrement",
  "iddelafiche",
  "idrecord",
  "idrekordu",
  "iddoregistro",
  "customermatesid",
];

export const ADDRESS_PART_WORDS: Readonly<Record<RecordAddressPart, readonly string[]>> = {
  street: [
    "street",
    "streetaddress",
    "addressline1",
    "address1",
    "strasse",
    "straße",
    "anschrift",
    "calle",
    "direccion",
    "rue",
    "via",
  ],
  line2: ["addressline2", "address2", "line2", "adresszusatz", "zusatz"],
  postalCode: ["postalcode", "postcode", "zip", "zipcode", "plz", "postleitzahl", "codigopostal", "codepostal", "cap"],
  city: ["city", "town", "ort", "stadt", "ciudad", "localidad", "ville", "citta", "comune"],
  region: ["region", "state", "province", "county", "bundesland", "provincia", "estado", "departement"],
  countryCode: ["country", "countrycode", "land", "pais", "pays", "paese", "nazione"],
};

const NAME_ENDINGS = ["name", "naam"];

const NAME_ENDING_LINK = 2;

const NAME_BEGINNING_LINK = 6;

const QUALIFIER_BEFORE = /^(?:primary|primare[nrs]?|associated|zugeordnete[nrs]?|zugehorige[nrs]?)+(?=.)/;

const QUALIFIER_AFTER = /(?<=.)(?:asociad[ao]s?|associee?s?|associat[aeio]|associad[ao]s?)$/;

function singular(word: string): string {
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  return word.length > 3 && word.endsWith("s") ? word.slice(0, -1) : word;
}

export function sameWord(left: string, right: string): boolean {
  return left === right || singular(left) === singular(right);
}

export function isWordOf(words: readonly string[], header: string): boolean {
  return words.some((word) => sameWord(word, header));
}

export function isNameOf(words: readonly string[], header: string): boolean {
  const linked = (start: string, end: string, link: number) => {
    const between = header.length - start.length - end.length;
    return between >= 0 && between <= link && header.startsWith(start) && header.endsWith(end);
  };
  return words.some(
    (word) =>
      NAME_ENDINGS.some((name) => linked(word, name, NAME_ENDING_LINK)) ||
      NAME_WORDS.some((name) => linked(name, word, NAME_BEGINNING_LINK)),
  );
}

export function synonymMatch(header: string, label: string): boolean {
  return (
    SYNONYM_GROUPS.some((group) => isWordOf(group, label) && isWordOf(group, header)) ||
    LIST_GROUPS.some((group) => isWordOf(group, label) && isNameOf(group, header))
  );
}

export function withoutQualifier(header: string): string {
  return header.replace(QUALIFIER_BEFORE, "").replace(QUALIFIER_AFTER, "");
}

export type XlsxListWords = { own: string[]; related: string[] };

export function xlsxListWords(labels: string[]): XlsxListWords {
  const known = labels.filter(Boolean);
  const inList = (group: readonly string[]) => known.some((label) => isWordOf(group, label));
  const related = inList(COMPANY_WORDS)
    ? CUSTOMER_WORDS
    : inList(CUSTOMER_WORDS) || inList(SUPPLIER_WORDS)
      ? COMPANY_WORDS
      : [];
  return { own: [...known, ...LIST_GROUPS.filter(inList).flat()], related };
}
