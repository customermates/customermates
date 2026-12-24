import type { AppMode } from "./environment";

import { productionSecretRefusal } from "./secret-strength";

const DATABASE_MISSING =
  "DATABASE_URL is not set. Set it to the address of the PostgreSQL database, which begins with postgresql://, and start again.";

export function productionStartRefusal(config: {
  appMode: AppMode;
  databaseUrl: string;
  authSecret: string;
  cronSecret: string | undefined;
}): string | null {
  const refusals = [config.databaseUrl ? null : DATABASE_MISSING, productionSecretRefusal(config)];
  return refusals.filter((refusal) => refusal !== null).join(" ") || null;
}
