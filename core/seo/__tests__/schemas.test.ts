import { describe, expect, it } from "vitest";

import {
  aggregateOfferSchema,
  articleSchema,
  datasetSchema,
  founderProfileSchema,
  organizationSchema,
  softwareApplicationSchema,
  webPageSchema,
  webSiteSchema,
} from "../schemas";

import { CONTENT_LOCALES, DEFAULT_LOCALE } from "@/i18n/locale-registry";

const organization = organizationSchema({ description: "A CRM for small teams" });

describe("aggregateOfferSchema", () => {
  it("spans the cheapest and dearest plan", () => {
    const offer = aggregateOfferSchema({ locale: DEFAULT_LOCALE });

    expect(offer).toMatchObject({
      "@type": "AggregateOffer",
      lowPrice: "0",
      highPrice: "149",
      offerCount: "5",
      priceCurrency: "EUR",
    });
  });

  it("derives the same catalog range in every content locale", () => {
    for (const locale of CONTENT_LOCALES) {
      const offer = aggregateOfferSchema({ locale });

      expect(offer?.lowPrice, `lowPrice for ${locale}`).toBe("0");
      expect(offer?.highPrice, `highPrice for ${locale}`).toBe("149");
    }
  });
});

describe("publisher logo", () => {
  it("uses the public logo asset for organization and article structured data", () => {
    const expected = `${organization.url}/images/light/customermates-square.svg`;

    expect(organization.logo).toBe(expected);
    expect(
      articleSchema({
        datePublished: "2026-08-26",
        description: "A sourced article",
        headline: "Agentic CRM",
        locale: "en",
        slug: "agentic-crm",
      }).publisher.logo.url,
    ).toBe(expected);
  });
});

describe("article images", () => {
  const params = {
    datePublished: "2026-08-26",
    description: "A sourced article",
    headline: "Agentic CRM",
    locale: "en",
    slug: "agentic-crm",
  };

  it("declares the article's language from the locale it is served in", () => {
    expect(articleSchema(params).inLanguage).toBe("en");
    expect(articleSchema({ ...params, locale: "de" }).inLanguage).toBe("de");
  });

  it("dates the article's modification by its publication unless a later date is given", () => {
    expect(articleSchema(params).dateModified).toBe(params.datePublished);
    expect(articleSchema({ ...params, dateModified: "2026-09-01" }).dateModified).toBe("2026-09-01");
  });

  it("uses the generated social image without requiring a visible article hero", () => {
    const schema = articleSchema(params);

    expect(schema.image).toHaveLength(1);
    expect(schema.image[0]).toContain("/og/image.png?");
    expect(schema.image[0]).not.toContain("/images/light/en/agentic-crm.png");
  });
});

describe("webPageSchema", () => {
  const params = {
    name: "Monday vs Salesforce",
    description: "A comparison.",
    locale: "de",
    path: "/de/compare/monday-vs-salesforce",
  };

  it("identifies the page by its canonical URL and language", () => {
    const schema = webPageSchema(params);
    expect(schema["@id"]).toMatch(/\/de\/compare\/monday-vs-salesforce$/);
    expect(schema.url).toBe(schema["@id"]);
    expect(schema.inLanguage).toBe("de");
  });

  it("dates the page only when its modification date is known", () => {
    expect(webPageSchema(params)).not.toHaveProperty("dateModified");
    expect(
      webPageSchema({
        ...params,
        dateModified: new Date("2026-10-27T07:01:50Z"),
      }).dateModified,
    ).toBe("2026-10-27T07:01:50.000Z");
  });

  it("names Customermates as the publisher and the software the page is about", () => {
    const schema = webPageSchema(params);
    expect(schema.publisher.name).toBe("Customermates");
    expect(schema.about["@type"]).toBe("SoftwareApplication");
  });
});

describe("webSiteSchema", () => {
  it("names the site with the CRM alternate name search engines show as the site name", () => {
    expect(webSiteSchema({ locale: "de" })).toMatchObject({
      "@type": "WebSite",
      alternateName: "Customermates CRM",
      inLanguage: "de",
      name: "Customermates",
      url: organization.url,
    });
  });
});

describe("our name in structured data", () => {
  it("names one company on every page, so its profiles belong to all of them", () => {
    const page = { description: "A page", locale: "en", name: "A page", path: "/en/pricing" };
    const references = [
      articleSchema({ datePublished: "2026-08-26", description: "", headline: "", locale: "en", slug: "a" }).publisher,
      founderProfileSchema("en").mainEntity.worksFor,
      softwareApplicationSchema({ description: "", locale: "en" }).publisher,
      webPageSchema(page).publisher,
      webSiteSchema({ locale: "en" }).publisher,
    ];

    expect(organization["@id"]).toBe(`${organization.url}/#organization`);
    for (const reference of references) expect(reference["@id"]).toBe(organization["@id"]);
    expect(webPageSchema(page).about["@id"]).toBe(softwareApplicationSchema({ description: "", locale: "de" })["@id"]);
    expect(webPageSchema(page).isPartOf["@id"]).toBe(webSiteSchema({ locale: "de" })["@id"]);
  });

  it("keeps the company, the product and the founder apart", () => {
    const product = softwareApplicationSchema({ description: "", locale: "en" });
    const founder = founderProfileSchema("en").mainEntity;

    expect(organization.sameAs).toContain("https://github.com/customermates");
    expect(organization.sameAs).not.toContain(product.sameAs);
    expect(founder.sameAs).not.toContain(product.sameAs);
    expect(organization.sameAs.filter((profile) => founder.sameAs.includes(profile))).toEqual([]);
  });
});

describe("datasetSchema", () => {
  it("leads to the measured section and offers the table under its licence", () => {
    expect(
      datasetSchema({
        anchor: "measured-memory",
        description: "Six systems measured",
        file: "/downloads/self-hosted-crm-resources-2026-12-23.csv",
        locale: "de",
        measuredOn: "2026-12-23",
        name: "Memory of six CRMs",
        slug: "open-source-crm",
      }),
    ).toMatchObject({
      "@type": "Dataset",
      creator: { "@id": organization["@id"] },
      temporalCoverage: "2026-12-23",
      distribution: {
        contentUrl: `${organization.url}/downloads/self-hosted-crm-resources-2026-12-23.csv`,
        encodingFormat: "text/csv",
      },
      license: "https://creativecommons.org/licenses/by/4.0/",
      url: `${organization.url}/de/blog/open-source-crm#measured-memory`,
    });
  });
});
