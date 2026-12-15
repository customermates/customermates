import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { productionSecretRefusal, secretWeakness } from "../secret-strength";

const RANDOM = "3f9c1e7a5b2d4860a1c3e5f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b";

function templateValue(name: string): string {
  const template = readFileSync(new URL("../../../.env.selfhost.template", import.meta.url), "utf8");
  const line = template.split("\n").find((candidate) => candidate.startsWith(`${name}=`));
  if (line === undefined) throw new Error(`${name} is not set in the self-hosted template`);
  return line.slice(name.length + 1).replaceAll('"', "");
}

describe("signing secret strength", () => {
  it.each(["change-this-to-a-long-random-secret", "XXX", "changeme", "Change-This-Password"])(
    "refuses the published placeholder %s in every app mode",
    (placeholder) => {
      expect(secretWeakness(placeholder, "self-hosted")).toBe("placeholder");
      expect(secretWeakness(placeholder, "cloud")).toBe("placeholder");
      expect(secretWeakness(placeholder, "demo")).toBe("placeholder");
    },
  );

  it("refuses a missing secret", () => {
    expect(secretWeakness(undefined, "self-hosted")).toBe("missing");
    expect(secretWeakness("   ", "cloud")).toBe("missing");
  });

  it("refuses a short or repetitive secret on a self-hosted instance", () => {
    expect(secretWeakness("only-twenty-four-chars-x", "self-hosted")).toBe("short");
    expect(secretWeakness("a".repeat(64), "self-hosted")).toBe("repetitive");
  });

  it("accepts a random secret of the documented length", () => {
    expect(secretWeakness(RANDOM, "self-hosted")).toBeNull();
    expect(secretWeakness(RANDOM.slice(0, 32), "self-hosted")).toBeNull();
  });

  it("names the variable, the reason and the command in the refusal", () => {
    const refusal = productionSecretRefusal({
      appMode: "self-hosted",
      authSecret: "change-this-to-a-long-random-secret",
      cronSecret: undefined,
    });

    expect(refusal).toContain("BETTER_AUTH_SECRET");
    expect(refusal).toContain("published placeholder");
    expect(refusal).toContain("openssl rand -hex 32");
  });

  it("checks the cron secret only when one is set", () => {
    expect(productionSecretRefusal({ appMode: "self-hosted", authSecret: RANDOM, cronSecret: undefined })).toBeNull();
    expect(productionSecretRefusal({ appMode: "self-hosted", authSecret: RANDOM, cronSecret: "" })).toBeNull();
    expect(productionSecretRefusal({ appMode: "self-hosted", authSecret: RANDOM, cronSecret: "secret" })).toContain(
      "CRON_SECRET",
    );
    expect(productionSecretRefusal({ appMode: "self-hosted", authSecret: RANDOM, cronSecret: RANDOM })).toBeNull();
  });
});

describe("self-hosted template defaults", () => {
  it.each(["BETTER_AUTH_SECRET", "POSTGRES_PASSWORD"])("ships %s without a usable value", (name) => {
    expect(templateValue(name)).toBe("");
  });

  it("makes Compose refuse to start while either value is empty", () => {
    const compose = readFileSync(new URL("../../../docker-compose.yml", import.meta.url), "utf8");

    expect(compose).toMatch(/^\s+BETTER_AUTH_SECRET: \$\{BETTER_AUTH_SECRET:\?[^}]+\}$/mu);
    expect(compose).toMatch(/^\s+POSTGRES_PASSWORD: \$\{POSTGRES_PASSWORD:\?[^}]+\}$/mu);
  });

  it("generates both values in the setup script and stops on the placeholder of an older template", () => {
    const setup = readFileSync(new URL("../../../scripts/selfhost-setup.sh", import.meta.url), "utf8");

    expect(setup).toContain("for VAR in POSTGRES_PASSWORD BETTER_AUTH_SECRET; do");
    expect(setup).toContain("openssl rand -hex 32");
    expect(setup).toContain('"$BETTER_AUTH_SECRET" = "change-this-to-a-long-random-secret"');
  });
});
