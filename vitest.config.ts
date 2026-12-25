import path from "path";

import { defineConfig } from "vitest/config";

const aliases = {
  "@": path.resolve(__dirname, "."),
  "server-only": path.resolve(__dirname, "./tests/helpers/server-only.ts"),
};
// CI and scripts/verify set VITEST_RETRY=1; the flaky reporter there lists every test that passed only on a retry.
const retry = Number(process.env.VITEST_RETRY ?? 0);
const testEnvironment = {
  APP_MODE: "self-hosted",
  BASE_URL: "http://localhost:4000",
  BETTER_AUTH_SECRET: "vitest-secret",
  POSTAL_CODE_DATA_URL: "off",
};
export const nodeTestInclude = [
  "**/__tests__/**/*.test.ts",
  "**/__tests__/**/*.test.tsx",
  "tests/conventions/*.test.ts",
];
export const domTestFiles = ["**/__tests__/**/*.dom.test.ts", "**/__tests__/**/*.dom.test.tsx"];

export default defineConfig({
  test: {
    globals: true,
    maxWorkers: 4,
    environment: "node",
    include: nodeTestInclude,
    exclude: ["node_modules", ".next", "generated", "**/.runs/**"],
    projects: [
      {
        resolve: { alias: aliases },
        test: {
          name: "node",
          globals: true,
          retry,
          environment: "node",
          env: testEnvironment,
          include: nodeTestInclude,
          exclude: ["node_modules", ".next", "generated", "**/.runs/**", ...domTestFiles],
          server: { deps: { inline: [/next-intl/] } },
        },
      },
      {
        resolve: { alias: aliases },
        test: {
          name: "dom",
          globals: true,
          retry,
          environment: "jsdom",
          env: testEnvironment,
          server: { deps: { inline: [/next-intl/] } },
          include: domTestFiles,
          exclude: ["node_modules", ".next", "generated", "**/.runs/**"],
        },
      },
    ],
    env: testEnvironment,
  },
  resolve: {
    alias: aliases,
  },
});
