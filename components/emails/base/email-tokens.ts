import type { CSSProperties } from "react";

import { BRAND_NAME } from "@/core/config/brand";

export const EMAIL_INK = "#0a0a0b";
export const EMAIL_MUTED = "#5f5f64";
export const EMAIL_RULE = "#e7e7ea";
export const EMAIL_PRIMARY = EMAIL_INK;
export const EMAIL_PRIMARY_FOREGROUND = "#ffffff";
export const EMAIL_BRAND = BRAND_NAME;

export const EMAIL_TEXT: CSSProperties = { margin: "16px 0", fontSize: "16px", lineHeight: "24px", color: EMAIL_INK };
export const EMAIL_MUTED_TEXT: CSSProperties = {
  margin: "16px 0",
  fontSize: "14px",
  lineHeight: "20px",
  color: EMAIL_MUTED,
};
export const EMAIL_FIELD: CSSProperties = { margin: "16px 0 0" };
export const EMAIL_FIELD_LABEL: CSSProperties = {
  margin: "0 0 4px",
  fontSize: "12px",
  lineHeight: "16px",
  fontWeight: 500,
  letterSpacing: "0.025em",
  textTransform: "uppercase",
  color: EMAIL_MUTED,
};
export const EMAIL_FIELD_VALUE: CSSProperties = {
  margin: 0,
  fontSize: "16px",
  lineHeight: "24px",
  color: EMAIL_INK,
};
