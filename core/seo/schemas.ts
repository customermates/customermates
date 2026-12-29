import { env } from "@/env";
import { COMMERCIAL_OFFERS } from "@/core/commercial/plan-catalog";
import { BRAND_NAME } from "@/core/config/brand";
import { ogImagePath } from "@/core/seo/og-image-url";
import { buildLocalePath } from "@/i18n/locale-paths";

export const WEBSITE_ALTERNATE_NAME = "Customermates CRM";
const ORGANIZATION_LOGO = `${env.BASE_URL}/images/light/customermates-square.svg`;
const SOURCE_REPOSITORY = "https://github.com/customermates/customermates";
const ORGANIZATION_SAME_AS = [
  "https://github.com/customermates",
  "https://www.linkedin.com/company/customermates/",
  "https://www.capterra.com/p/10036425/Customermates/",
];
const FOUNDER_NAME = "Benjamin Wagner";
const FOUNDER_SAME_AS = ["https://www.linkedin.com/in/wagner-benjamin/", "https://x.com/benjiwagn"];
const DATASET_LICENCE = "https://creativecommons.org/licenses/by/4.0/";

const ORGANIZATION_REFERENCE = {
  "@type": "Organization",
  "@id": `${env.BASE_URL}/#organization`,
  name: BRAND_NAME,
  url: env.BASE_URL,
} as const;

const SOFTWARE_ID = `${env.BASE_URL}/#software`;
const WEBSITE_ID = `${env.BASE_URL}/#website`;

export function organizationSchema(params: { description: string }) {
  return {
    "@context": "https://schema.org",
    ...ORGANIZATION_REFERENCE,
    alternateName: WEBSITE_ALTERNATE_NAME,
    description: params.description,
    logo: ORGANIZATION_LOGO,
    founder: { "@type": "Person", name: FOUNDER_NAME, sameAs: FOUNDER_SAME_AS },
    address: { "@type": "PostalAddress", addressCountry: "DE" },
    sameAs: ORGANIZATION_SAME_AS,
  };
}

export function webSiteSchema(params: { locale: string }) {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": WEBSITE_ID,
    name: BRAND_NAME,
    alternateName: WEBSITE_ALTERNATE_NAME,
    url: env.BASE_URL,
    inLanguage: params.locale,
    publisher: ORGANIZATION_REFERENCE,
  };
}

export function aggregateOfferSchema(params: { locale: string }) {
  const paid = COMMERCIAL_OFFERS.map((offer) => offer.unitPriceMinor / 100);
  if (paid.length === 0) return undefined;
  const amounts = [0, ...paid];

  return {
    "@type": "AggregateOffer",
    lowPrice: String(Math.min(...amounts)),
    highPrice: String(Math.max(...amounts)),
    priceCurrency: COMMERCIAL_OFFERS[0].currency,
    offerCount: String(amounts.length),
    url: `${env.BASE_URL}${buildLocalePath(params.locale, "/pricing")}`,
  };
}

export function softwareApplicationSchema(params: { description: string; locale: string }) {
  const offers = aggregateOfferSchema({ locale: params.locale });

  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    "@id": SOFTWARE_ID,
    name: BRAND_NAME,
    url: `${env.BASE_URL}${buildLocalePath(params.locale, "/")}`,
    sameAs: SOURCE_REPOSITORY,
    description: params.description,
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web, macOS, Windows, Linux",
    ...(offers ? { offers } : {}),
    publisher: ORGANIZATION_REFERENCE,
  };
}

export function articleSchema(params: {
  authorName?: string;
  authorUrl?: string;
  datePublished: string;
  dateModified?: string;
  description: string;
  headline: string;
  locale: string;
  slug: string;
}) {
  const url = `${env.BASE_URL}${buildLocalePath(params.locale, `/blog/${params.slug}`)}`;
  const ogImage = `${env.BASE_URL}${ogImagePath(params.headline, params.description)}`;
  return {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: params.headline,
    description: params.description,
    image: [ogImage],
    datePublished: params.datePublished,
    dateModified: params.dateModified ?? params.datePublished,
    inLanguage: params.locale,
    author: {
      "@type": "Person",
      name: params.authorName ?? FOUNDER_NAME,
      url: params.authorUrl ?? `${env.BASE_URL}${buildLocalePath(params.locale, "/about")}`,
      ...((params.authorName ?? FOUNDER_NAME) === FOUNDER_NAME ? { sameAs: FOUNDER_SAME_AS } : {}),
    },
    publisher: { ...ORGANIZATION_REFERENCE, logo: { "@type": "ImageObject", url: ORGANIZATION_LOGO } },
    mainEntityOfPage: {
      "@type": "WebPage",
      "@id": url,
    },
  };
}

export function datasetSchema(params: {
  anchor: string;
  description: string;
  file: string;
  locale: string;
  measuredOn: string;
  name: string;
  slug: string;
}) {
  return {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: params.name,
    description: params.description,
    url: `${env.BASE_URL}${buildLocalePath(params.locale, `/blog/${params.slug}`)}#${params.anchor}`,
    creator: ORGANIZATION_REFERENCE,
    temporalCoverage: params.measuredOn,
    isAccessibleForFree: true,
    license: DATASET_LICENCE,
    distribution: {
      "@type": "DataDownload",
      contentUrl: `${env.BASE_URL}${params.file}`,
      encodingFormat: "text/csv",
    },
  };
}

export function webPageSchema(params: {
  dateModified?: Date;
  description: string;
  locale: string;
  name: string;
  path: string;
}) {
  const url = `${env.BASE_URL}${params.path}`;

  return {
    "@context": "https://schema.org",
    "@type": "WebPage",
    "@id": url,
    url,
    name: params.name,
    description: params.description,
    inLanguage: params.locale,
    ...(params.dateModified ? { dateModified: params.dateModified.toISOString() } : {}),
    isPartOf: { "@type": "WebSite", "@id": WEBSITE_ID, name: BRAND_NAME, url: env.BASE_URL },
    about: {
      "@type": "SoftwareApplication",
      "@id": SOFTWARE_ID,
      name: BRAND_NAME,
      url: `${env.BASE_URL}${buildLocalePath(params.locale, "/")}`,
      applicationCategory: "BusinessApplication",
    },
    publisher: { ...ORGANIZATION_REFERENCE, logo: { "@type": "ImageObject", url: ORGANIZATION_LOGO } },
  };
}

export function breadcrumbListSchema(crumbs: { name: string; path: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((crumb, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: crumb.name,
      item: `${env.BASE_URL}${crumb.path}`,
    })),
  };
}

export function itemListSchema(items: { name: string; path: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    numberOfItems: items.length,
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      url: `${env.BASE_URL}${item.path}`,
    })),
  };
}

export function faqPageSchema(entries: { question: string; answer: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: entries.map((entry) => ({
      "@type": "Question",
      name: entry.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: entry.answer,
      },
    })),
  };
}

export function founderProfileSchema(locale: string) {
  return {
    "@context": "https://schema.org",
    "@type": "ProfilePage",
    url: `${env.BASE_URL}${buildLocalePath(locale, "/about")}`,
    inLanguage: locale,
    mainEntity: {
      "@type": "Person",
      name: FOUNDER_NAME,
      jobTitle: "Founder",
      sameAs: FOUNDER_SAME_AS,
      worksFor: ORGANIZATION_REFERENCE,
    },
  };
}
