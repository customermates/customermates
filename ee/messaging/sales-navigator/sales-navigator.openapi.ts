import type { ZodOpenApiOperationObject } from "zod-openapi";

import {
  CommonApiResponses,
  MessagingProviderApiResponses,
  NotFoundApiResponse,
} from "@/core/api/structured-interactor-handler";

import { LinkedinBrowseSalesListSchema } from "./linkedin-browse-sales-list.interactor";
import { LinkedinListSalesListsSchema } from "./linkedin-list-sales-lists.interactor";
import { LinkedinListSalesSearchParametersSchema } from "./linkedin-list-sales-search-parameters.interactor";
import { LinkedinSaveToSalesListSchema } from "./linkedin-save-to-sales-list.interactor";
import { LinkedinSearchSalesCompaniesSchema } from "./linkedin-search-sales-companies.interactor";
import { LinkedinSearchSalesNavigatorSchema } from "./linkedin-search-sales-navigator.interactor";
import { LinkedinSearchSalesPeopleSchema } from "./linkedin-search-sales-people.interactor";
import {
  LinkedinSaveToSalesListResultSchema,
  SalesCompanyPageSchema,
  SalesListItemPageSchema,
  SalesListPageSchema,
  SalesSearchParameterPageSchema,
} from "./sales-navigator.schema";

export const linkedinSearchSalesNavigatorOperation: ZodOpenApiOperationObject = {
  operationId: "searchSalesNavigator",
  summary: "Run a Sales Navigator search from a URL",
  description:
    "Executes a LinkedIn Sales Navigator search from a pasted search URL through a connected LinkedIn account and returns the result rows page by page (offset pagination). Requires the connected account to have a Sales Navigator subscription.",
  tags: ["messaging"],
  security: [{ apiKeyAuth: [] }],
  requestBody: {
    required: true,
    content: {
      "application/json": {
        schema: LinkedinSearchSalesNavigatorSchema,
      },
    },
  },
  responses: {
    "200": {
      description: "A page of Sales Navigator search results.",
      content: {
        "application/json": {
          schema: SalesListItemPageSchema,
        },
      },
    },
    ...CommonApiResponses,
    ...NotFoundApiResponse,
    ...MessagingProviderApiResponses,
  },
};

export const linkedinSearchSalesPeopleOperation: ZodOpenApiOperationObject = {
  operationId: "searchSalesPeople",
  summary: "Search Sales Navigator people (leads)",
  description:
    "Runs a structured LinkedIn Sales Navigator people search through a connected LinkedIn account. Filters take parameter ids resolved via the search-parameters endpoint (location, industry, company, job title, and more) plus native enums like seniority and company headcount. Returns lead rows page by page (offset pagination, LinkedIn caps a single search at 2500 results). Requires the connected account to have a Sales Navigator subscription.",
  tags: ["messaging"],
  security: [{ apiKeyAuth: [] }],
  requestBody: {
    required: true,
    content: {
      "application/json": {
        schema: LinkedinSearchSalesPeopleSchema,
      },
    },
  },
  responses: {
    "200": {
      description: "A page of Sales Navigator people search results.",
      content: {
        "application/json": {
          schema: SalesListItemPageSchema,
        },
      },
    },
    ...CommonApiResponses,
    ...NotFoundApiResponse,
    ...MessagingProviderApiResponses,
  },
};

export const linkedinSearchSalesCompaniesOperation: ZodOpenApiOperationObject = {
  operationId: "searchSalesCompanies",
  summary: "Search Sales Navigator companies (accounts)",
  description:
    "Runs a structured LinkedIn Sales Navigator company search through a connected LinkedIn account. Filters take parameter ids resolved via the search-parameters endpoint (location, industry, account lists) plus native ranges like headcount, annual revenue and spotlights. Returns company rows page by page (offset pagination, LinkedIn caps a single company search at 1000 results). Requires the connected account to have a Sales Navigator subscription.",
  tags: ["messaging"],
  security: [{ apiKeyAuth: [] }],
  requestBody: {
    required: true,
    content: {
      "application/json": {
        schema: LinkedinSearchSalesCompaniesSchema,
      },
    },
  },
  responses: {
    "200": {
      description: "A page of Sales Navigator company search results.",
      content: {
        "application/json": {
          schema: SalesCompanyPageSchema,
        },
      },
    },
    ...CommonApiResponses,
    ...NotFoundApiResponse,
    ...MessagingProviderApiResponses,
  },
};

export const linkedinListSalesSearchParametersOperation: ZodOpenApiOperationObject = {
  operationId: "listSalesSearchParameters",
  summary: "List Sales Navigator search parameters",
  description:
    "Resolves the parameter ids used by the Sales Navigator people and company search filters. Pass a type (LOCATION, INDUSTRY, JOB_TITLE, COMPANY, LEAD_LIST, ACCOUNT_LIST and more) and optional keywords to look up matching ids with display names. LEAD_LIST and ACCOUNT_LIST also resolve existing list ids by name.",
  tags: ["messaging"],
  security: [{ apiKeyAuth: [] }],
  requestBody: {
    required: true,
    content: {
      "application/json": {
        schema: LinkedinListSalesSearchParametersSchema,
      },
    },
  },
  responses: {
    "200": {
      description: "A page of search parameters (id and display name).",
      content: {
        "application/json": {
          schema: SalesSearchParameterPageSchema,
        },
      },
    },
    ...CommonApiResponses,
    ...NotFoundApiResponse,
    ...MessagingProviderApiResponses,
  },
};

export const linkedinListSalesListsOperation: ZodOpenApiOperationObject = {
  operationId: "listSalesLists",
  summary: "List Sales Navigator lists",
  description:
    "Lists the Sales Navigator lead lists (kind leads, default) or account lists (kind accounts) of a connected LinkedIn account. Lists can only be created in the Sales Navigator UI; the API reads and fills existing lists.",
  tags: ["messaging"],
  security: [{ apiKeyAuth: [] }],
  requestBody: {
    required: true,
    content: {
      "application/json": {
        schema: LinkedinListSalesListsSchema,
      },
    },
  },
  responses: {
    "200": {
      description: "A page of Sales Navigator lists.",
      content: {
        "application/json": {
          schema: SalesListPageSchema,
        },
      },
    },
    ...CommonApiResponses,
    ...NotFoundApiResponse,
    ...MessagingProviderApiResponses,
  },
};

export const linkedinBrowseSalesListOperation: ZodOpenApiOperationObject = {
  operationId: "browseSalesList",
  summary: "Browse a Sales Navigator list",
  description:
    "Returns the leads (kind leads, default) or accounts (kind accounts) saved in a Sales Navigator list of a connected LinkedIn account, page by page (offset pagination).",
  tags: ["messaging"],
  security: [{ apiKeyAuth: [] }],
  requestBody: {
    required: true,
    content: {
      "application/json": {
        schema: LinkedinBrowseSalesListSchema,
      },
    },
  },
  responses: {
    "200": {
      description: "A page of list members.",
      content: {
        "application/json": {
          schema: SalesListItemPageSchema,
        },
      },
    },
    ...CommonApiResponses,
    ...NotFoundApiResponse,
    ...MessagingProviderApiResponses,
  },
};

export const linkedinSaveToSalesListOperation: ZodOpenApiOperationObject = {
  operationId: "saveToSalesList",
  summary: "Save a lead or account to a Sales Navigator list",
  description:
    "Saves a person (kind leads, providerId is the LinkedIn user id) or a company (kind accounts, providerId is the LinkedIn company id) to an existing Sales Navigator list on a connected LinkedIn account. New lists must be created in the Sales Navigator UI first.",
  tags: ["messaging"],
  security: [{ apiKeyAuth: [] }],
  requestBody: {
    required: true,
    content: {
      "application/json": {
        schema: LinkedinSaveToSalesListSchema,
      },
    },
  },
  responses: {
    "200": {
      description: "Confirmation that the item was saved to the list.",
      content: {
        "application/json": {
          schema: LinkedinSaveToSalesListResultSchema,
        },
      },
    },
    ...CommonApiResponses,
    ...NotFoundApiResponse,
    ...MessagingProviderApiResponses,
  },
};
