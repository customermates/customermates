import { useLocale, useTranslations } from "next-intl";

import { BrowserFrame } from "./browser-frame";
import { LiveDemoLink } from "./live-demo-link";
import { DEMO_RECORD_LIST_PATHS, demoWorkspacePath, demoWorkspaceSlug, localProductDemoSrc } from "./product-demo-src";
import { SolutionStageImage } from "./solution-stage-image";
import { PUBLIC_DEMO_ORIGIN } from "@/core/config/brand";
import { cn } from "@/core/utils/cn";
import { env } from "@/env";
import { type ContentLocale, appLocaleOrDefault, contentLocaleOrDefault } from "@/i18n/locale-registry";
import solutionCaptureManifest from "@/core/solutions/solution-capture-manifest.json";
import solutionStagePhoneCaptures from "@/core/solutions/solution-stage-phone-captures.json";
import { type SolutionCaptureManifest, solutionCapturePair } from "@/core/solutions/solution-captures";
import { DEMO_DEFAULT_SOLUTION_ID, type SolutionId } from "@/core/solutions/solution-catalog";
import {
  SOLUTION_STAGE_MAIN_CAPTURE_TAB,
  type SolutionStagePhoneCaptures,
  solutionStagePhonePoster,
} from "@/core/solutions/solution-stage";

export { DEMO_RECORD_LIST_PATHS, DEMO_RECORD_TYPE_IDS } from "./product-demo-src";

export const PRODUCT_DEMO_PATHS = [
  "/dashboard",
  "/inbox",
  DEMO_RECORD_LIST_PATHS.deals,
  DEMO_RECORD_LIST_PATHS.contacts,
  DEMO_RECORD_LIST_PATHS.organizations,
  DEMO_RECORD_LIST_PATHS.tasks,
  "/settings/api-keys",
  "/settings/channels",
  "/settings/webhooks",
] as const;

export type ProductDemoPath = (typeof PRODUCT_DEMO_PATHS)[number];
export type ProductDemoPresentation = "article" | "standalone";

type DemoCopy = {
  eyebrow: string;
  fallback: string;
  guideLabel: string;
  guidedTasks: Record<ProductDemoPath, readonly string[]>;
  standardDisclosure: string;
  hostedDisclosure: string;
  titles: Record<ProductDemoPath, string>;
};

const COPY = {
  en: {
    eyebrow: "Explore the product",
    fallback: "The embedded demo is taking longer than expected. Open it in a new tab to keep exploring.",
    guideLabel: "Try these three things",
    guidedTasks: {
      "/dashboard": ["Scan the seeded overview", "Open a core CRM record", "Check how the workspace is organized"],
      [DEMO_RECORD_LIST_PATHS.contacts]: [
        "Scan the contact list",
        "Open one seeded contact",
        "Review its linked CRM context",
      ],
      [DEMO_RECORD_LIST_PATHS.deals]: [
        "Review the pipeline stages",
        "Open one seeded deal",
        "Compare total and weighted value",
      ],
      "/inbox": ["Open a seeded conversation", "Check its participant context", "Compare the connected channels"],
      [DEMO_RECORD_LIST_PATHS.organizations]: [
        "Scan the account list",
        "Open one seeded organization",
        "Review its linked records",
      ],
      [DEMO_RECORD_LIST_PATHS.tasks]: [
        "Switch between task views",
        "Open one seeded task",
        "Review its owner and linked records",
      ],
      "/settings/api-keys": [
        "Review the API-key controls",
        "Check how a key is created",
        "Review key status and access",
      ],
      "/settings/channels": [
        "Review the available providers",
        "Open one connected account",
        "Check its sharing and sync state",
      ],
      "/settings/webhooks": [
        "Review the configured endpoints",
        "Open the create-webhook flow",
        "Inspect the available event choices",
      ],
    },
    standardDisclosure:
      "Public, seeded product demo. It uses synthetic sample data; no customer account or customer data is shown. When Mate is enabled for this demo environment, it starts closed so the CRM workflow stays unobstructed.",
    hostedDisclosure:
      "Public, seeded demo of hosted Customermates. It uses synthetic sample data; no customer account or customer data is shown. When Mate is enabled for this demo environment, it starts closed. This illustrates the managed product UI, not a self-hosted deployment.",
    titles: {
      "/dashboard": "Customermates dashboard with synthetic sample data",
      [DEMO_RECORD_LIST_PATHS.contacts]: "Customermates contact list with synthetic sample data",
      [DEMO_RECORD_LIST_PATHS.deals]: "Customermates deal pipeline with synthetic sample data",
      "/inbox": "Customermates unified inbox with synthetic sample data",
      [DEMO_RECORD_LIST_PATHS.organizations]: "Customermates organization list with synthetic sample data",
      [DEMO_RECORD_LIST_PATHS.tasks]: "Customermates task workspace with synthetic sample data",
      "/settings/api-keys": "Customermates API-key settings with synthetic sample data",
      "/settings/channels": "Customermates connected-account settings with synthetic sample data",
      "/settings/webhooks": "Customermates webhook settings with synthetic sample data",
    },
  },
  de: {
    eyebrow: "Produkt kennenlernen",
    fallback:
      "Die eingebettete Demo braucht länger als erwartet. Öffnen Sie sie in einem neuen Tab, um weiterzumachen.",
    guideLabel: "Probieren Sie diese drei Schritte",
    guidedTasks: {
      "/dashboard": [
        "Verschaffen Sie sich einen Überblick",
        "Öffnen Sie einen CRM-Datensatz",
        "Prüfen Sie den Aufbau des Workspaces",
      ],
      [DEMO_RECORD_LIST_PATHS.contacts]: [
        "Prüfen Sie die Kontaktliste",
        "Öffnen Sie einen Beispielkontakt",
        "Prüfen Sie den verknüpften CRM-Kontext",
      ],
      [DEMO_RECORD_LIST_PATHS.deals]: [
        "Prüfen Sie die Pipeline-Phasen",
        "Öffnen Sie einen Beispiel-Deal",
        "Vergleichen Sie Gesamt- und gewichteten Wert",
      ],
      "/inbox": [
        "Öffnen Sie eine Beispiel-Konversation",
        "Prüfen Sie den Teilnehmerkontext",
        "Vergleichen Sie die verbundenen Kanäle",
      ],
      [DEMO_RECORD_LIST_PATHS.organizations]: [
        "Prüfen Sie die Unternehmensliste",
        "Öffnen Sie ein Beispielunternehmen",
        "Prüfen Sie die verknüpften Datensätze",
      ],
      [DEMO_RECORD_LIST_PATHS.tasks]: [
        "Wechseln Sie zwischen den Aufgabenansichten",
        "Öffnen Sie eine Beispielaufgabe",
        "Prüfen Sie Verantwortliche und Verknüpfungen",
      ],
      "/settings/api-keys": [
        "Prüfen Sie die API-Key-Verwaltung",
        "Öffnen Sie den Erstellungsablauf",
        "Prüfen Sie Status und Zugriff",
      ],
      "/settings/channels": [
        "Prüfen Sie die verfügbaren Anbieter",
        "Öffnen Sie ein verbundenes Konto",
        "Prüfen Sie Freigabe und Synchronisierung",
      ],
      "/settings/webhooks": [
        "Prüfen Sie die konfigurierten Endpunkte",
        "Öffnen Sie den Webhook-Dialog",
        "Prüfen Sie die verfügbaren Ereignisse",
      ],
    },
    standardDisclosure:
      "Öffentliche, vorbefüllte Produktdemo mit synthetischen Beispieldaten. Es werden weder ein Kundenkonto noch Kundendaten angezeigt. Ist Mate in dieser Demo aktiviert, bleibt das Mate-Fenster anfangs geschlossen, damit das CRM frei sichtbar ist.",
    hostedDisclosure:
      "Öffentliche, vorbefüllte Demo der gehosteten Customermates-Version mit synthetischen Beispieldaten. Es werden weder ein Kundenkonto noch Kundendaten angezeigt. Ist Mate in dieser Demo aktiviert, bleibt das Mate-Fenster anfangs geschlossen. Die Demo zeigt die Oberfläche der verwalteten Cloud, keine selbst gehostete Installation.",
    titles: {
      "/dashboard": "Customermates-Dashboard mit synthetischen Beispieldaten",
      [DEMO_RECORD_LIST_PATHS.contacts]: "Customermates-Kontaktliste mit synthetischen Beispieldaten",
      [DEMO_RECORD_LIST_PATHS.deals]: "Customermates-Deal-Pipeline mit synthetischen Beispieldaten",
      "/inbox": "Einheitlicher Customermates-Posteingang mit synthetischen Beispieldaten",
      [DEMO_RECORD_LIST_PATHS.organizations]: "Customermates-Unternehmensliste mit synthetischen Beispieldaten",
      [DEMO_RECORD_LIST_PATHS.tasks]: "Customermates-Aufgabenbereich mit synthetischen Beispieldaten",
      "/settings/api-keys": "Customermates-API-Key-Einstellungen mit synthetischen Beispieldaten",
      "/settings/channels": "Einstellungen für verbundene Customermates-Konten mit Beispieldaten",
      "/settings/webhooks": "Customermates-Webhook-Einstellungen mit synthetischen Beispieldaten",
    },
  },
  fr: {
    eyebrow: "Découvrir le produit",
    fallback: "La démo intégrée met plus de temps que prévu à charger. Ouvrez-la dans un nouvel onglet pour continuer.",
    guideLabel: "Essayez ces trois choses",
    guidedTasks: {
      "/dashboard": [
        "Parcourez la vue d'ensemble préremplie",
        "Ouvrez un enregistrement du CRM",
        "Voyez comment l'espace de travail est organisé",
      ],
      [DEMO_RECORD_LIST_PATHS.contacts]: [
        "Parcourez la liste des contacts",
        "Ouvrez un contact d'exemple",
        "Consultez son contexte CRM lié",
      ],
      [DEMO_RECORD_LIST_PATHS.deals]: [
        "Passez en revue les étapes du pipeline",
        "Ouvrez une affaire d'exemple",
        "Comparez la valeur totale et la valeur pondérée",
      ],
      "/inbox": [
        "Ouvrez une conversation d'exemple",
        "Consultez le contexte des participants",
        "Comparez les canaux connectés",
      ],
      [DEMO_RECORD_LIST_PATHS.organizations]: [
        "Parcourez la liste des organisations",
        "Ouvrez une organisation d'exemple",
        "Consultez ses enregistrements liés",
      ],
      [DEMO_RECORD_LIST_PATHS.tasks]: [
        "Passez d'une vue des tâches à l'autre",
        "Ouvrez une tâche d'exemple",
        "Consultez son responsable et ses enregistrements liés",
      ],
      "/settings/api-keys": [
        "Passez en revue la gestion des clés API",
        "Voyez comment une clé est créée",
        "Consultez le statut et les accès d'une clé",
      ],
      "/settings/channels": [
        "Passez en revue les fournisseurs disponibles",
        "Ouvrez un compte connecté",
        "Consultez son partage et sa synchronisation",
      ],
      "/settings/webhooks": [
        "Passez en revue les points de terminaison configurés",
        "Ouvrez la création d'un webhook",
        "Examinez les événements disponibles",
      ],
    },
    standardDisclosure:
      "Démo publique et préremplie du produit, avec des données d'exemple synthétiques en anglais ; aucun compte ni aucune donnée client n'est affiché. Si Mate est activé dans cet environnement de démo, sa fenêtre reste d'abord fermée pour laisser le CRM bien visible.",
    hostedDisclosure:
      "Démo publique et préremplie de la version hébergée de Customermates, avec des données d'exemple synthétiques en anglais ; aucun compte ni aucune donnée client n'est affiché. Si Mate est activé dans cet environnement de démo, sa fenêtre reste d'abord fermée. La démo montre l'interface du cloud géré, pas une installation auto-hébergée.",
    titles: {
      "/dashboard": "Tableau de bord Customermates avec des données d'exemple synthétiques",
      [DEMO_RECORD_LIST_PATHS.contacts]: "Liste de contacts Customermates avec des données d'exemple synthétiques",
      [DEMO_RECORD_LIST_PATHS.deals]: "Pipeline d'affaires Customermates avec des données d'exemple synthétiques",
      "/inbox": "Boîte de réception unifiée Customermates avec des données d'exemple synthétiques",
      [DEMO_RECORD_LIST_PATHS.organizations]:
        "Liste d'organisations Customermates avec des données d'exemple synthétiques",
      [DEMO_RECORD_LIST_PATHS.tasks]: "Espace des tâches Customermates avec des données d'exemple synthétiques",
      "/settings/api-keys": "Paramètres des clés API Customermates avec des données d'exemple synthétiques",
      "/settings/channels": "Paramètres des comptes connectés Customermates avec des données d'exemple",
      "/settings/webhooks": "Paramètres des webhooks Customermates avec des données d'exemple synthétiques",
    },
  },
  it: {
    eyebrow: "Esplora il prodotto",
    fallback: "La demo integrata impiega più del previsto a caricarsi. Aprila in una nuova scheda per continuare.",
    guideLabel: "Prova queste tre cose",
    guidedTasks: {
      "/dashboard": [
        "Scorri la panoramica già compilata",
        "Apri un record del CRM",
        "Guarda come è organizzato lo spazio di lavoro",
      ],
      [DEMO_RECORD_LIST_PATHS.contacts]: [
        "Scorri l'elenco dei contatti",
        "Apri un contatto di esempio",
        "Controlla il contesto CRM collegato",
      ],
      [DEMO_RECORD_LIST_PATHS.deals]: [
        "Esamina le fasi della pipeline",
        "Apri una trattativa di esempio",
        "Confronta il valore totale e quello ponderato",
      ],
      "/inbox": [
        "Apri una conversazione di esempio",
        "Controlla il contesto dei partecipanti",
        "Confronta i canali collegati",
      ],
      [DEMO_RECORD_LIST_PATHS.organizations]: [
        "Scorri l'elenco delle organizzazioni",
        "Apri un'organizzazione di esempio",
        "Controlla i record collegati",
      ],
      [DEMO_RECORD_LIST_PATHS.tasks]: [
        "Passa da una vista delle attività all'altra",
        "Apri un'attività di esempio",
        "Controlla il responsabile e i record collegati",
      ],
      "/settings/api-keys": [
        "Esamina la gestione delle chiavi API",
        "Guarda come si crea una chiave",
        "Controlla lo stato e gli accessi di una chiave",
      ],
      "/settings/channels": [
        "Esamina i provider disponibili",
        "Apri un account collegato",
        "Controlla la condivisione e la sincronizzazione",
      ],
      "/settings/webhooks": [
        "Esamina gli endpoint configurati",
        "Apri la creazione di un webhook",
        "Controlla gli eventi disponibili",
      ],
    },
    standardDisclosure:
      "Demo pubblica e già compilata del prodotto, con dati di esempio sintetici in inglese; non mostra account né dati di clienti. Se Mate è attivo in questo ambiente demo, la sua finestra resta inizialmente chiusa per lasciare ben visibile il CRM.",
    hostedDisclosure:
      "Demo pubblica e già compilata della versione cloud di Customermates, con dati di esempio sintetici in inglese; non mostra account né dati di clienti. Se Mate è attivo in questo ambiente demo, la sua finestra resta inizialmente chiusa. La demo mostra l'interfaccia del cloud gestito, non un'installazione self-hosted.",
    titles: {
      "/dashboard": "Dashboard di Customermates con dati di esempio sintetici",
      [DEMO_RECORD_LIST_PATHS.contacts]: "Elenco contatti di Customermates con dati di esempio sintetici",
      [DEMO_RECORD_LIST_PATHS.deals]: "Pipeline delle trattative di Customermates con dati di esempio sintetici",
      "/inbox": "Posta in arrivo unificata di Customermates con dati di esempio sintetici",
      [DEMO_RECORD_LIST_PATHS.organizations]: "Elenco organizzazioni di Customermates con dati di esempio sintetici",
      [DEMO_RECORD_LIST_PATHS.tasks]: "Area attività di Customermates con dati di esempio sintetici",
      "/settings/api-keys": "Impostazioni delle chiavi API di Customermates con dati di esempio sintetici",
      "/settings/channels": "Impostazioni degli account collegati di Customermates con dati di esempio",
      "/settings/webhooks": "Impostazioni dei webhook di Customermates con dati di esempio sintetici",
    },
  },
  es: {
    eyebrow: "Explora el producto",
    fallback: "La demo integrada está tardando más de lo esperado. Ábrela en una pestaña nueva para seguir explorando.",
    guideLabel: "Prueba estas tres cosas",
    guidedTasks: {
      "/dashboard": [
        "Recorre el resumen ya preparado",
        "Abre un registro del CRM",
        "Mira cómo está organizado el espacio de trabajo",
      ],
      [DEMO_RECORD_LIST_PATHS.contacts]: [
        "Recorre la lista de contactos",
        "Abre un contacto de ejemplo",
        "Revisa el contexto CRM vinculado",
      ],
      [DEMO_RECORD_LIST_PATHS.deals]: [
        "Revisa las etapas del pipeline",
        "Abre una oportunidad de ejemplo",
        "Compara el valor total y el ponderado",
      ],
      "/inbox": [
        "Abre una conversación de ejemplo",
        "Revisa el contexto de los participantes",
        "Compara los canales conectados",
      ],
      [DEMO_RECORD_LIST_PATHS.organizations]: [
        "Recorre la lista de organizaciones",
        "Abre una organización de ejemplo",
        "Revisa los registros vinculados",
      ],
      [DEMO_RECORD_LIST_PATHS.tasks]: [
        "Cambia entre las vistas de tareas",
        "Abre una tarea de ejemplo",
        "Revisa el responsable y los registros vinculados",
      ],
      "/settings/api-keys": [
        "Revisa la gestión de claves API",
        "Mira cómo se crea una clave",
        "Revisa el estado y el acceso de una clave",
      ],
      "/settings/channels": [
        "Revisa los proveedores disponibles",
        "Abre una cuenta conectada",
        "Revisa el uso compartido y la sincronización",
      ],
      "/settings/webhooks": [
        "Revisa los endpoints configurados",
        "Abre la creación de un webhook",
        "Revisa los eventos disponibles",
      ],
    },
    standardDisclosure:
      "Demo pública y ya preparada del producto, con datos de ejemplo sintéticos; no muestra cuentas ni datos de clientes. Si Mate está activo en este entorno de demo, su ventana empieza cerrada para que el CRM se vea bien.",
    hostedDisclosure:
      "Demo pública y ya preparada de la versión en la nube de Customermates, con datos de ejemplo sintéticos; no muestra cuentas ni datos de clientes. Si Mate está activo en este entorno de demo, su ventana empieza cerrada. La demo muestra la interfaz de la nube gestionada, no una instalación autoalojada.",
    titles: {
      "/dashboard": "Panel de Customermates con datos de ejemplo sintéticos",
      [DEMO_RECORD_LIST_PATHS.contacts]: "Lista de contactos de Customermates con datos de ejemplo sintéticos",
      [DEMO_RECORD_LIST_PATHS.deals]: "Pipeline de oportunidades de Customermates con datos de ejemplo sintéticos",
      "/inbox": "Bandeja de entrada unificada de Customermates con datos de ejemplo sintéticos",
      [DEMO_RECORD_LIST_PATHS.organizations]:
        "Lista de organizaciones de Customermates con datos de ejemplo sintéticos",
      [DEMO_RECORD_LIST_PATHS.tasks]: "Área de tareas de Customermates con datos de ejemplo sintéticos",
      "/settings/api-keys": "Ajustes de claves API de Customermates con datos de ejemplo sintéticos",
      "/settings/channels": "Ajustes de cuentas conectadas de Customermates con datos de ejemplo",
      "/settings/webhooks": "Ajustes de webhooks de Customermates con datos de ejemplo sintéticos",
    },
  },
  pt: {
    eyebrow: "Explore o produto",
    fallback: "A demo integrada está demorando mais do que o esperado. Abra em uma nova aba para continuar explorando.",
    guideLabel: "Experimente estas três coisas",
    guidedTasks: {
      "/dashboard": [
        "Percorra a visão geral já preenchida",
        "Abra um registro do CRM",
        "Veja como o espaço de trabalho está organizado",
      ],
      [DEMO_RECORD_LIST_PATHS.contacts]: [
        "Percorra a lista de contatos",
        "Abra um contato de exemplo",
        "Confira o contexto do CRM vinculado",
      ],
      [DEMO_RECORD_LIST_PATHS.deals]: [
        "Revise as etapas do pipeline",
        "Abra um negócio de exemplo",
        "Compare o valor total e o ponderado",
      ],
      "/inbox": [
        "Abra uma conversa de exemplo",
        "Confira o contexto dos participantes",
        "Compare os canais conectados",
      ],
      [DEMO_RECORD_LIST_PATHS.organizations]: [
        "Percorra a lista de organizações",
        "Abra uma organização de exemplo",
        "Confira os registros vinculados",
      ],
      [DEMO_RECORD_LIST_PATHS.tasks]: [
        "Alterne entre as visualizações de tarefas",
        "Abra uma tarefa de exemplo",
        "Confira o responsável e os registros vinculados",
      ],
      "/settings/api-keys": [
        "Revise o gerenciamento de chaves de API",
        "Veja como uma chave é criada",
        "Confira o status e o acesso de uma chave",
      ],
      "/settings/channels": [
        "Revise os provedores disponíveis",
        "Abra uma conta conectada",
        "Confira o compartilhamento e a sincronização",
      ],
      "/settings/webhooks": [
        "Revise os endpoints configurados",
        "Abra a criação de um webhook",
        "Confira os eventos disponíveis",
      ],
    },
    standardDisclosure:
      "Demo pública e já preenchida do produto, com dados de exemplo sintéticos; não mostra contas nem dados de clientes. Se o Mate estiver ativo neste ambiente de demo, a janela dele começa fechada para deixar o CRM bem visível.",
    hostedDisclosure:
      "Demo pública e já preenchida da versão em nuvem do Customermates, com dados de exemplo sintéticos; não mostra contas nem dados de clientes. Se o Mate estiver ativo neste ambiente de demo, a janela dele começa fechada. A demo mostra a interface da nuvem gerenciada, não uma instalação auto-hospedada.",
    titles: {
      "/dashboard": "Painel do Customermates com dados de exemplo sintéticos",
      [DEMO_RECORD_LIST_PATHS.contacts]: "Lista de contatos do Customermates com dados de exemplo sintéticos",
      [DEMO_RECORD_LIST_PATHS.deals]: "Pipeline de negócios do Customermates com dados de exemplo sintéticos",
      "/inbox": "Caixa de entrada unificada do Customermates com dados de exemplo sintéticos",
      [DEMO_RECORD_LIST_PATHS.organizations]: "Lista de organizações do Customermates com dados de exemplo sintéticos",
      [DEMO_RECORD_LIST_PATHS.tasks]: "Área de tarefas do Customermates com dados de exemplo sintéticos",
      "/settings/api-keys": "Configurações de chaves de API do Customermates com dados de exemplo sintéticos",
      "/settings/channels": "Configurações de contas conectadas do Customermates com dados de exemplo",
      "/settings/webhooks": "Configurações de webhooks do Customermates com dados de exemplo sintéticos",
    },
  },
  pl: {
    eyebrow: "Poznaj produkt",
    fallback: "Wbudowane demo ładuje się dłużej niż zwykle. Otwórz je w nowej karcie, aby dalej je przeglądać.",
    guideLabel: "Wypróbuj te trzy rzeczy",
    guidedTasks: {
      "/dashboard": [
        "Przejrzyj gotowy przegląd",
        "Otwórz rekord w CRM",
        "Zobacz, jak zorganizowana jest przestrzeń robocza",
      ],
      [DEMO_RECORD_LIST_PATHS.contacts]: [
        "Przejrzyj listę kontaktów",
        "Otwórz przykładowy kontakt",
        "Sprawdź powiązany kontekst CRM",
      ],
      [DEMO_RECORD_LIST_PATHS.deals]: [
        "Przejrzyj etapy lejka sprzedaży",
        "Otwórz przykładową szansę sprzedaży",
        "Porównaj wartość całkowitą i ważoną",
      ],
      "/inbox": ["Otwórz przykładową rozmowę", "Sprawdź kontekst uczestników", "Porównaj połączone kanały"],
      [DEMO_RECORD_LIST_PATHS.organizations]: [
        "Przejrzyj listę organizacji",
        "Otwórz przykładową organizację",
        "Sprawdź powiązane rekordy",
      ],
      [DEMO_RECORD_LIST_PATHS.tasks]: [
        "Przełączaj się między widokami zadań",
        "Otwórz przykładowe zadanie",
        "Sprawdź osobę odpowiedzialną i powiązane rekordy",
      ],
      "/settings/api-keys": [
        "Przejrzyj zarządzanie kluczami API",
        "Zobacz, jak tworzy się klucz",
        "Sprawdź status i dostęp klucza",
      ],
      "/settings/channels": [
        "Przejrzyj dostępnych dostawców",
        "Otwórz połączone konto",
        "Sprawdź udostępnianie i synchronizację",
      ],
      "/settings/webhooks": [
        "Przejrzyj skonfigurowane endpointy",
        "Otwórz tworzenie webhooka",
        "Sprawdź dostępne zdarzenia",
      ],
    },
    standardDisclosure:
      "Publiczne, gotowe demo produktu z syntetycznymi danymi przykładowymi; nie pokazuje kont ani danych klientów. Jeśli Mate jest aktywny w tym środowisku demo, jego okno jest na początku zamknięte, aby CRM był dobrze widoczny.",
    hostedDisclosure:
      "Publiczne, gotowe demo wersji chmurowej Customermates z syntetycznymi danymi przykładowymi; nie pokazuje kont ani danych klientów. Jeśli Mate jest aktywny w tym środowisku demo, jego okno jest na początku zamknięte. Demo pokazuje interfejs zarządzanej chmury, a nie instalację self-hosted.",
    titles: {
      "/dashboard": "Pulpit Customermates z syntetycznymi danymi przykładowymi",
      [DEMO_RECORD_LIST_PATHS.contacts]: "Lista kontaktów Customermates z syntetycznymi danymi przykładowymi",
      [DEMO_RECORD_LIST_PATHS.deals]: "Lejek szans sprzedaży Customermates z syntetycznymi danymi przykładowymi",
      "/inbox": "Wspólna skrzynka odbiorcza Customermates z syntetycznymi danymi przykładowymi",
      [DEMO_RECORD_LIST_PATHS.organizations]: "Lista organizacji Customermates z syntetycznymi danymi przykładowymi",
      [DEMO_RECORD_LIST_PATHS.tasks]: "Obszar zadań Customermates z syntetycznymi danymi przykładowymi",
      "/settings/api-keys": "Ustawienia kluczy API Customermates z syntetycznymi danymi przykładowymi",
      "/settings/channels": "Ustawienia połączonych kont Customermates z danymi przykładowymi",
      "/settings/webhooks": "Ustawienia webhooków Customermates z syntetycznymi danymi przykładowymi",
    },
  },
  nl: {
    eyebrow: "Ontdek het product",
    fallback: "De ingesloten demo laadt langzamer dan verwacht. Open hem in een nieuw tabblad om verder te kijken.",
    guideLabel: "Probeer deze drie dingen",
    guidedTasks: {
      "/dashboard": ["Bekijk het ingevulde overzicht", "Open een CRM-record", "Bekijk hoe de werkruimte is ingedeeld"],
      [DEMO_RECORD_LIST_PATHS.contacts]: [
        "Blader door de lijst met contactpersonen",
        "Open een voorbeeldcontact",
        "Bekijk de gekoppelde CRM-context",
      ],
      [DEMO_RECORD_LIST_PATHS.deals]: [
        "Bekijk de fases van de pipeline",
        "Open een voorbeelddeal",
        "Vergelijk de totale en de gewogen waarde",
      ],
      "/inbox": ["Open een voorbeeldgesprek", "Bekijk de context van de deelnemers", "Vergelijk de gekoppelde kanalen"],
      [DEMO_RECORD_LIST_PATHS.organizations]: [
        "Blader door de lijst met organisaties",
        "Open een voorbeeldorganisatie",
        "Bekijk de gekoppelde records",
      ],
      [DEMO_RECORD_LIST_PATHS.tasks]: [
        "Wissel tussen de taakweergaven",
        "Open een voorbeeldtaak",
        "Bekijk de verantwoordelijke en de gekoppelde records",
      ],
      "/settings/api-keys": [
        "Bekijk het beheer van API-sleutels",
        "Bekijk hoe je een sleutel aanmaakt",
        "Bekijk de status en toegang van een sleutel",
      ],
      "/settings/channels": [
        "Bekijk de beschikbare providers",
        "Open een gekoppeld account",
        "Bekijk delen en synchroniseren",
      ],
      "/settings/webhooks": [
        "Bekijk de ingestelde endpoints",
        "Open het aanmaken van een webhook",
        "Bekijk de beschikbare events",
      ],
    },
    standardDisclosure:
      "Openbare, ingevulde demo van het product met synthetische voorbeelddata; er worden geen accounts of klantgegevens getoond. Als Mate in deze demo-omgeving actief is, blijft het venster eerst gesloten zodat het CRM goed zichtbaar is.",
    hostedDisclosure:
      "Openbare, ingevulde demo van de cloudversie van Customermates met synthetische voorbeelddata; er worden geen accounts of klantgegevens getoond. Als Mate in deze demo-omgeving actief is, blijft het venster eerst gesloten. De demo toont de interface van de beheerde cloud, geen self-hosted installatie.",
    titles: {
      "/dashboard": "Dashboard van Customermates met synthetische voorbeelddata",
      [DEMO_RECORD_LIST_PATHS.contacts]: "Lijst met contactpersonen van Customermates met synthetische voorbeelddata",
      [DEMO_RECORD_LIST_PATHS.deals]: "Dealpipeline van Customermates met synthetische voorbeelddata",
      "/inbox": "Gedeelde inbox van Customermates met synthetische voorbeelddata",
      [DEMO_RECORD_LIST_PATHS.organizations]: "Lijst met organisaties van Customermates met synthetische voorbeelddata",
      [DEMO_RECORD_LIST_PATHS.tasks]: "Takenoverzicht van Customermates met synthetische voorbeelddata",
      "/settings/api-keys": "Instellingen voor API-sleutels van Customermates met synthetische voorbeelddata",
      "/settings/channels": "Instellingen voor gekoppelde accounts van Customermates met voorbeelddata",
      "/settings/webhooks": "Instellingen voor webhooks van Customermates met synthetische voorbeelddata",
    },
  },
} as const satisfies Record<ContentLocale, DemoCopy>;

function isProductDemoPath(path: string): path is ProductDemoPath {
  return PRODUCT_DEMO_PATHS.some((candidate) => candidate === path);
}

export function productDemoPath(path: string): ProductDemoPath {
  if (!isProductDemoPath(path)) throw new Error(`Unsupported product demo path: ${path}`);
  return path;
}

export function buildProductDemoUrl(locale: string, path: string, solutionId?: SolutionId): string {
  const demoPath = productDemoPath(path);
  const query = demoPath === "/inbox" ? "threadId=latest&agentChat=closed" : "agentChat=closed";

  return `${PUBLIC_DEMO_ORIGIN}${demoWorkspacePath(locale, demoPath, solutionId)}?${query}`;
}

export function solutionDemoWorkspaceSlug(solutionId: SolutionId, uiLocale: string): string {
  return demoWorkspaceSlug(uiLocale, solutionId);
}

function dashboardPosters(solutionId: SolutionId, pageLocale: string) {
  const pair = solutionCapturePair(solutionCaptureManifest as SolutionCaptureManifest, solutionId, pageLocale);
  const phonePoster = solutionStagePhonePoster(
    solutionStagePhoneCaptures as SolutionStagePhoneCaptures,
    solutionId,
    SOLUTION_STAGE_MAIN_CAPTURE_TAB,
    pageLocale,
  );
  if (!pair || !phonePoster) throw new Error(`No picture of the dashboard of ${solutionId} for ${pageLocale}`);

  return { phonePoster, poster: { dark: pair.dark.main, light: pair.light.main } };
}

type LiveDemoProps = {
  solutionId?: SolutionId;
  src: string;
  title: string;
};

export function LiveDemo({ solutionId = DEMO_DEFAULT_SOLUTION_ID, src, title }: LiveDemoProps) {
  const t = useTranslations();
  const uiLocale = appLocaleOrDefault(useLocale());
  const embed = env.APP_MODE !== "self-hosted";
  const liveSrc = localProductDemoSrc(src);

  return (
    <BrowserFrame
      embed={embed}
      fallbackMessage={COPY[contentLocaleOrDefault(uiLocale)].fallback}
      src={liveSrc}
      title={title}
    >
      <SolutionStageImage
        alt={title}
        name={SOLUTION_STAGE_MAIN_CAPTURE_TAB}
        sizes="(min-width: 80rem) 72rem, 100vw"
        {...dashboardPosters(solutionId, uiLocale)}
      />

      <LiveDemoLink className={embed ? "lg:hidden" : undefined} href={liveSrc} label={t("SolutionStage.livePrompt")} />
    </BrowserFrame>
  );
}

type Props = {
  hostedBoundary?: boolean;
  path: ProductDemoPath;
  presentation?: ProductDemoPresentation;
  solutionId?: SolutionId;
};

export function ProductDemo({ hostedBoundary = false, path, presentation = "article", solutionId }: Props) {
  const uiLocale = appLocaleOrDefault(useLocale());
  const locale: ContentLocale = contentLocaleOrDefault(uiLocale);
  const copy = COPY[locale];
  const disclosure = hostedBoundary ? copy.hostedDisclosure : copy.standardDisclosure;

  return (
    <figure
      className={cn("not-prose mx-auto w-full max-w-live-preview", presentation === "article" ? "my-12" : "my-0")}
      data-product-demo={path}
      data-product-demo-presentation={presentation}
      data-product-demo-solution={solutionId}
    >
      <figcaption
        className={cn(
          "mb-5 grid gap-5 sm:grid-cols-[minmax(0,1fr)_minmax(16rem,.75fr)] sm:items-start",
          presentation === "article" && "border-y border-border py-5",
        )}
      >
        <span className="block max-w-2xl">
          <span className="mk-eyebrow block leading-5">{copy.eyebrow}</span>

          <span className="mt-2 block text-sm leading-6 text-muted-foreground">{disclosure}</span>
        </span>

        <span className="block">
          <span className="mk-caption block">{copy.guideLabel}</span>

          <span className="mt-2 grid gap-1.5">
            {copy.guidedTasks[path].map((task, index) => (
              <span key={task} className="flex items-start gap-2 text-xs leading-5 text-foreground/80">
                <span className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full bg-foreground/[0.07] text-[9px] font-medium text-foreground">
                  {index + 1}
                </span>

                {task}
              </span>
            ))}
          </span>
        </span>
      </figcaption>

      <LiveDemo
        solutionId={solutionId}
        src={buildProductDemoUrl(uiLocale, path, solutionId)}
        title={copy.titles[path]}
      />
    </figure>
  );
}
