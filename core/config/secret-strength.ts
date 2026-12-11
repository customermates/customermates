import type { AppMode } from "./environment";

export const SELF_HOSTED_SECRET_MIN_LENGTH = 32;

const MIN_DISTINCT_CHARACTERS = 8;

const PUBLISHED_PLACEHOLDERS: ReadonlySet<string> = new Set([
  "change-this-to-a-long-random-secret",
  "change-this-password",
  "changeme",
  "change-me",
  "secret",
  "password",
  "xxx",
]);

export type SecretWeakness = "missing" | "placeholder" | "short" | "repetitive";

export function secretWeakness(value: string | undefined, appMode: AppMode): SecretWeakness | null {
  const secret = value?.trim() ?? "";
  if (!secret) return "missing";
  if (PUBLISHED_PLACEHOLDERS.has(secret.toLowerCase())) return "placeholder";
  if (appMode !== "self-hosted") return null;
  if (secret.length < SELF_HOSTED_SECRET_MIN_LENGTH) return "short";
  if (new Set(secret).size < MIN_DISTINCT_CHARACTERS) return "repetitive";
  return null;
}

const REASONS: Record<SecretWeakness, string> = {
  missing: "is not set",
  placeholder: "is a published placeholder value, so anyone can forge what it signs",
  short: `is shorter than ${SELF_HOSTED_SECRET_MIN_LENGTH} characters`,
  repetitive: "repeats too few different characters to be random",
};

function refusal(name: string, weakness: SecretWeakness, consequence: string): string {
  return `${name} ${REASONS[weakness]}. Set it to a random value, for example the output of \`openssl rand -hex 32\`, and start again. ${consequence}`;
}

export function productionSecretRefusal(config: {
  appMode: AppMode;
  authSecret: string | undefined;
  cronSecret: string | undefined;
}): string | null {
  const auth = secretWeakness(config.authSecret, config.appMode);
  if (auth) {
    return refusal(
      "BETTER_AUTH_SECRET",
      auth,
      "Changing it signs every user out and invalidates the links it signed.",
    );
  }

  if (!config.cronSecret?.trim()) return null;
  const cron = secretWeakness(config.cronSecret, config.appMode);
  return cron ? refusal("CRON_SECRET", cron, "Use the new value in the scheduler that calls /api/cron.") : null;
}
