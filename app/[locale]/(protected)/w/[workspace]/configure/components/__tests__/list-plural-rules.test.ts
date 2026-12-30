import { describe, expect, it } from "vitest";

import { suggestListPlural } from "../list-plural";

const REPAIRED: Record<string, string> = {
  en: `Child Children, Grandchild Grandchildren, Person People, Salesperson Salespeople, Foreman Foremen,
    Analysis Analyses, Diagnosis Diagnoses, Basis Bases, Hypothesis Hypotheses, Criterion Criteria,
    Shelf Shelves, Half Halves, Leaf Leaves, Wolf Wolves, Knife Knives, Life Lives, Quiz Quizzes,
    Tech Techs, Hero Heroes, Potato Potatoes, Lens Lenses, Canvas Canvases, Alias Aliases, Atlas Atlases,
    Equipment Equipment, Feedback Feedback, Software Software, Data Data, Media Media, People People`,
  de: `Auftrag Aufträge, Vertrag Verträge, Antrag Anträge, Vorschlag Vorschläge, Vorgang Vorgänge, Raum Räume,
    Plan Pläne, Umsatz Umsätze, Einkauf Einkäufe, Fall Fälle, Markt Märkte, Kanal Kanäle, Gast Gäste, Arzt Ärzte,
    Amt Ämter, Haus Häuser, Buch Bücher, Fach Fächer, Bild Bilder, Mitglied Mitglieder, Land Länder, Stadt Städte,
    Wunsch Wünsche, Auskunft Auskünfte, Fachkraft Fachkräfte, Schaden Schäden, Mangel Mängel, Kundin Kundinnen,
    Mitarbeiterin Mitarbeiterinnen, Lieferant Lieferanten, Interessent Interessenten, Patient Patienten,
    Kandidat Kandidaten, Spezialist Spezialisten, Investor Investoren, Lizenz Lizenzen, Agentur Agenturen,
    Klinik Kliniken, Nachricht Nachrichten, Person Personen, Datenbank Datenbanken, Frist Fristen, Nummer Nummern,
    Regel Regeln, Preis Preise, Kurs Kurse, Prozess Prozesse, Beschluss Beschlüsse, Reisepass Reisepässe,
    Ergebnis Ergebnisse, Zeugnis Zeugnisse, Ziel Ziele, Papier Papiere, Material Materialien, Konto Konten,
    Kriterium Kriterien, Gebäude Gebäude, Praxis Praxen, Notiz Notizen, Lead Leads, Deal Deals, Ticket Tickets,
    Team Teams, Workshop Workshops, Abonnement Abonnements, Website Websites, Großauftrag Großaufträge,
    Anspruch Ansprüche, Entwurf Entwürfe, Verstoß Verstöße, Zutat Zutaten, Kita Kitas, Domain Domains,
    Training Trainings, Zahlungsart Zahlungsarten, Vollmacht Vollmachten, Zentrum Zentren, Praktikum Praktika,
    Kaufmann Kaufleute, Obmann Obmänner, Fahrrad Fahrräder, Merkblatt Merkblätter, Gehalt Gehälter,
    Wirtschaftsgut Wirtschaftsgüter, Passwort Passwörter, Vorstand Vorstände, Betriebsrat Betriebsräte,
    Anwalt Anwälte, Schrank Schränke, Werkstatt Werkstätten, Flug Flüge, Kündigungsgrund Kündigungsgründe,
    Bauernhof Bauernhöfe, Lohn Löhne, Kindergarten Kindergärten`,
  es: `Organización Organizaciones, Reunión Reuniones, Sesión Sesiones, Cotización Cotizaciones, Camión Camiones,
    Función Funciones, Almacén Almacenes, Jardín Jardines, Plan Planes, Tren Trenes, Imagen Imágenes, Orden Órdenes,
    Examen Exámenes, Joven Jóvenes, Volumen Volúmenes, Margen Márgenes, Origen Orígenes, Resumen Resúmenes,
    Régimen Regímenes, Carácter Caracteres, Interés Intereses, País Países, Autobús Autobuses, Mes Meses, Menú Menús,
    Lead Leads, Deal Deals, Ticket Tickets, Chat Chats, Web Webs, Email Emails, Partner Partners`,
  fr: `Festival Festivals, Travail Travaux, Bail Baux, Vitrail Vitraux, Bal Bals, Carnaval Carnavals,
    Récital Récitals, Régal Régals, Pneu Pneus, Bijou Bijoux, Deal Deals`,
  it: `Ufficio Uffici, Servizio Servizi, Negozio Negozi, Studio Studi, Viaggio Viaggi, Stipendio Stipendi,
    Socio Soci, Elenco Elenchi, Banco Banchi, Parco Parchi, Incarico Incarichi, Gioco Giochi, Catalogo Cataloghi,
    Luogo Luoghi, Albergo Alberghi, Obbligo Obblighi, Impiego Impieghi, Provincia Province, Denuncia Denunce,
    Spiaggia Spiagge, Problema Problemi, Programma Programmi, Sistema Sistemi, Tema Temi, Giornalista Giornalisti,
    Specialista Specialisti, Uomo Uomini, Collega Colleghi, Foto Foto, Video Video, Auto Auto, File File,
    Software Software, Serie Serie, Specie Specie, Superficie Superfici`,
};

const RIGHT_BEFORE: Record<string, string> = {
  en: `Contact Contacts, Company Companies, Property Properties, Process Processes, Status Statuses, Address Addresses,
    Branch Branches, Match Matches, Box Boxes, Tax Taxes, Business Businesses, Campus Campuses, Series Series,
    Human Humans, German Germans, Roof Roofs, Belief Beliefs, Proof Proofs, Chief Chiefs, Photo Photos, Zero Zeros,
    Survey Surveys, Policy Policies, Invoice Invoices, Employee Employees, Saga Sagas, Tariff Tariffs`,
  de: `Kontakt Kontakte, Firma Firmen, Unternehmen Unternehmen, Rechnung Rechnungen, Projekt Projekte, Kunde Kunden,
    Partner Partner, Dokument Dokumente, Segment Segmente, Bericht Berichte, Gericht Gerichte, Verlag Verlage,
    Monitor Monitore, Tresor Tresore, Garagentor Garagentore, Werktor Werktore, Angebot Angebote, Verbot Verbote,
    Grad Grade, Haushalt Haushalte, Inhalt Inhalte, Fettgehalt Fettgehalte, Leutnant Leutnante, Belang Belange,
    Fahrzeug Fahrzeuge, Metall Metalle, Ideal Ideale, Katalog Kataloge, Termin Termine, Magazin Magazine,
    Protest Proteste, Fabrikat Fabrikate, Organ Organe, Pinsel Pinsel, Riegel Riegel, Spanier Spanier,
    Ring Ringe, Vorwort Vorworte, Leads Leads, Balladen Balladen, Büro Büros, Partei Parteien`,
  es: `Contacto Contactos, Cliente Clientes, Proveedor Proveedores, Oportunidad Oportunidades, Ley Leyes, Luz Luces,
    Raíz Raíces, Análisis Análisis, Crisis Crisis, Lunes Lunes, Café Cafés, Sofá Sofás, Club Clubes, Álbum Álbumes,
    Papel Papeles, Hotel Hoteles, Material Materiales, Taller Talleres, Mujer Mujeres, Bien Bienes, Cafés Cafés,
    Actividad Actividades, Vehículo Vehículos, Factura Facturas, Marroquí Marroquíes, Informes Informes`,
  fr: `Contact Contacts, Client Clients, Devis Devis, Prix Prix, Choix Choix, Gaz Gaz, Avis Avis, Cours Cours,
    Bureau Bureaux, Tableau Tableaux, Niveau Niveaux, Jeu Jeux, Lieu Lieux, Neveu Neveux, Canal Canaux,
    Journal Journaux, Animal Animaux, Local Locaux, Terminal Terminaux, Hôpital Hôpitaux, Capital Capitaux,
    Signal Signaux, Détail Détails, Portail Portails, Mail Mails, Trou Trous, Matériel Matériels, Appel Appels`,
  it: `Contatto Contatti, Azienda Aziende, Organizzazione Organizzazioni, Cliente Clienti, Fornitore Fornitori,
    Attività Attività, Società Società, Analisi Analisi, Tecnico Tecnici, Medico Medici, Amico Amici, Traffico Traffici,
    Psicologo Psicologi, Asparago Asparagi, Greco Greci, Parroco Parroci, Zio Zii, Invio Invii, Rinvio Rinvii,
    Avvio Avvii, Banca Banche, Paga Paghe, Agenzia Agenzie, Farmacia Farmacie, Strategia Strategie, Energia Energie,
    Allergia Allergie, Lista Liste, Rivista Riviste, Intervista Interviste, Firma Firme, Piattaforma Piattaforme,
    Gestore Gestori, Duomo Duomi, Lead Lead, Deal Deal, Team Team`,
};

const pairsOf = (list: string) => list.split(",").map((pair) => pair.trim().split(/\s+/) as [string, string]);
const suggested = (pairs: Array<[string, string]>, locale: string) =>
  pairs.map(([name]) => [name, suggestListPlural(name, locale)]);

describe.each(Object.keys(REPAIRED))("list plural rules in %s", (locale) => {
  it("suggests the plural its grammar asks for", () => {
    const pairs = pairsOf(REPAIRED[locale]);

    expect(suggested(pairs, locale)).toEqual(pairs);
  });

  it("keeps the names the endings alone already got right", () => {
    const pairs = pairsOf(RIGHT_BEFORE[locale]);

    expect(pairs.length).toBeGreaterThanOrEqual(25);
    expect(suggested(pairs, locale)).toEqual(pairs);
  });
});

describe("a last word that only ends like a noun with an umlaut", () => {
  it.each(["Deutschland", "Kunden Ausland", "Kunden Inland", "Kunden gesamt", "Umsatz insgesamt"])(
    "makes no other word of %s",
    (name) => {
      expect(suggestListPlural(name, "de")).not.toMatch(/länder$|ämter$/);
    },
  );
});

describe("the case of a list name", () => {
  it.each([
    ["AUFTRAG", "de", "AUFTRÄGE"],
    ["auftrag", "de", "aufträge"],
    ["E-Mail", "de", "E-Mails"],
    ["orden", "es", "órdenes"],
    ["ANALYSIS", "en", "ANALYSES"],
  ])("follows %s", (name, locale, plural) => {
    expect(suggestListPlural(name, locale)).toBe(plural);
  });
});
