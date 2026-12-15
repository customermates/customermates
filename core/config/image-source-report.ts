export const IMAGE_SOURCE_REPORT_PATH = "/api/csp-report";

export const IMAGE_SOURCE_REPORT_GROUP = "csp";

export const IMAGE_SOURCE_REPORT_ONLY_POLICY = `img-src 'self' data: blob:; report-uri ${IMAGE_SOURCE_REPORT_PATH}; report-to ${IMAGE_SOURCE_REPORT_GROUP}`;

export const IMAGE_SOURCE_REPORTING_ENDPOINTS = `${IMAGE_SOURCE_REPORT_GROUP}="${IMAGE_SOURCE_REPORT_PATH}"`;

export const IMAGE_SOURCE_REPORT_HEADERS = [
  { key: "Content-Security-Policy-Report-Only", value: IMAGE_SOURCE_REPORT_ONLY_POLICY },
  { key: "Reporting-Endpoints", value: IMAGE_SOURCE_REPORTING_ENDPOINTS },
] as const;
