import { z } from "zod";

import { isIanaTimeZone } from "@/core/utils/time-zone";

export const TimeZoneSchema = z
  .string()
  .min(1)
  .max(64)
  .refine(isIanaTimeZone, "Use an IANA time zone such as Europe/Berlin");
