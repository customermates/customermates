import type { NextConfig } from "next";

import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";

import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD } from "next/constants";
import createNextIntlPlugin from "next-intl/plugin";
import { createMDX } from "fumadocs-mdx/next";
import { withWorkflow } from "workflow/next";

import { env } from "@/env";
import { frameAncestorsPolicy } from "@/core/config/environment";
import { fullyQualifiedHostAliases } from "@/core/config/request-origin";
import { PAGE_HEADERS } from "@/core/config/page-headers";
import { PUBLIC_FORM_FRAME_POLICY, PUBLIC_FORM_FRAME_SOURCE } from "@/core/config/public-form-frame";
import { IMAGE_SOURCE_REPORT_HEADERS } from "@/core/config/image-source-report";
import { BROKEN_LINK_REDIRECTS } from "@/core/seo/broken-link-redirects";
import { permanentAliasRedirects } from "@/core/seo/permanent-redirects";
import { PERMANENT_ROUTE_ALIASES, retiredAppRouteRedirects } from "@/core/seo/route-aliases";
import { recordFileParserPackages } from "@/features/record-file-index/record-file-parser-packages";
import { CONTENT_LOCALES } from "@/i18n/locale-registry";

const withNextIntl = createNextIntlPlugin("./i18n/request.ts");

const withMDX = createMDX({
  configPath: "./core/fumadocs/source.config.ts",
});

// The record file text parser runs in a worker thread that loads these packages from node_modules at run time,
// so the workflow function, the route that reads a file given to Mate and the file preview route have to ship them
// and everything they depend on. Turbopack keeps every file an include glob matches, so folders a package never loads
// in Node (the browser bundles of exceljs) are left out here.
function packageTrees(names: string[], skipped: Record<string, string[]>, root = process.cwd()): string[] {
  const found = new Map<string, string>();
  const visit = (name: string, from: string) => {
    for (let directory = from; ; directory = dirname(directory)) {
      const candidate = join(directory, "node_modules", name);
      if (existsSync(join(candidate, "package.json"))) {
        const path = relative(root, candidate);
        if (path.startsWith("..") || found.has(path)) return;
        found.set(path, name);
        const manifest = JSON.parse(readFileSync(join(candidate, "package.json"), "utf8")) as {
          dependencies?: Record<string, string>;
          optionalDependencies?: Record<string, string>;
        };
        for (const dependency of Object.keys({ ...manifest.dependencies, ...manifest.optionalDependencies }))
          visit(dependency, candidate);
        return;
      }
      if (dirname(directory) === directory) return;
    }
  };
  for (const name of names) visit(name, root);
  return [...found].flatMap(([path, name]) => {
    const skip = skipped[name];
    if (!skip) return [`./${path}/**/*`];
    return readdirSync(join(root, path), { withFileTypes: true })
      .filter((entry) => !skip.includes(entry.name))
      .map((entry) => (entry.isDirectory() ? `./${path}/${entry.name}/**/*` : `./${path}/${entry.name}`));
  });
}

const recordFileParserTrees = packageTrees(recordFileParserPackages(), { exceljs: ["dist"] });

const nextConfig: NextConfig = {
  serverExternalPackages: ["@prisma/client-runtime-utils"],

  env: {
    NEXT_INTL_CONFIG_PATH: "i18n/request.ts",
  },

  htmlLimitedBots: /.*/,

  devIndicators: process.env.CRM_LOCAL_TEST_TRANSPORT === "true" ? false : { position: "top-left" },

  compress: true,

  outputFileTracingIncludes: {
    // The template bundles and the raw docs manifest are read from disk at run time (core/utils/runtime-json.ts) and
    // are not in the webpack graph: as JSON modules they were emitted once per server layer and chunk group (the
    // manifest four to six times, 7 to 8 MB each) and, with the rest of the branch's growth, took the Vercel build
    // over its heap. Any route can reach them through the dependency container, so every route keeps them.
    "/**": ["./features/templates/bundles/*.json", "./generated/raw-docs-manifest.json"],
    "/.well-known/workflow/v1/flow": [
      "./node_modules/quickjs-wasi/package.json",
      "./node_modules/quickjs-wasi/dist/*.js",
      "./node_modules/quickjs-wasi/quickjs.wasm",
      ...recordFileParserTrees,
    ],
    "/api/agent/files/*/complete": recordFileParserTrees,
    "/api/v1/files/*/preview": recordFileParserTrees,
    // The OG image route reads its fonts and logo from process.cwd(), which webpack does not trace.
    "/og/*": [
      "./node_modules/@fontsource/inter/files/inter-latin-400-normal.woff",
      "./node_modules/@fontsource/inter/files/inter-latin-700-normal.woff",
      "./public/images/light/customermates-square.svg",
    ],
  },

  // Each frontmatter module the content heads import depends on its MDX file at build time, so every route that reads
  // a head (metadata, footer, sitemap, hubs) traced all of content/** (34 MB). Nothing reads content/ at run time.
  outputFileTracingExcludes: {
    "/**": ["./content/**"],
  },

  images: {
    formats: ["image/avif", "image/webp"],
    // 90 is the film poster's quality (components/marketing/product-film-poster-blur.ts); 75 is the default.
    qualities: [75, 90],
  },

  // CI's static job type-checks every pull request and push to main, so the production builds on Vercel and in CI's
  // browser workflow (NEXT_SKIP_TYPECHECK=1) do not repeat it inside next build. There it took about 2.5 minutes and
  // could run out of the build heap. Docker and local builds still type-check.
  typescript: { ignoreBuildErrors: process.env.VERCEL === "1" || process.env.NEXT_SKIP_TYPECHECK === "1" },

  experimental: {
    ...(process.env.CRM_LOCAL_TEST_TRANSPORT === "true" ? { turbopackFileSystemCacheForDev: false } : {}),
    // Workers that build the static pages; measured for Vercel's build machine in
    // docs/engineering/hosting-and-deployment.md ("Build machines").
    cpus: Number(process.env.NEXT_STATIC_WORKERS) || (process.env.VERCEL === "1" ? 4 : 2),
    webpackBuildWorker: true,
    webpackMemoryOptimizations: true,
    globalNotFound: true,
    // Loading every page module at the start holds about 1 GB on an instance that nobody has opened yet, and a container
    // limited to 1 GB was killed four times before it ran (2026-12-24). On demand it starts there in 5 seconds with less
    // than 0.5 GB, and only the first view of each page takes longer.
    preloadEntriesOnStart: env.APP_MODE !== "self-hosted",
    serverSourceMaps: false,
    serverMinification: false,
    turbopackSourceMaps: false,
    serverActions: {
      bodySizeLimit: "25mb",
      allowedOrigins: fullyQualifiedHostAliases(env.AUTH_ALLOWED_HOSTS),
    },
    // Credential-scoped file content requests bypass body cloning; ordinary request buffering stays bounded.
    proxyClientMaxBodySize: 26 * 1024 * 1024,
    optimizePackageImports: [
      "lucide-react",
      "recharts",
      "react-grid-layout",
      "zod",
      "framer-motion",
      "fumadocs-ui",
      "lodash",
    ],
  },

  productionBrowserSourceMaps: false,
  enablePrerenderSourceMaps: false,

  // Webpack's persistent cache was measured on 4 cores (2026-11-01): a warm build was 76 s faster, a cold one 33 s slower,
  // and it peaked at 12 GB with a 3.2 GB cache to store. The memory cache keeps the build inside an 8 GB machine.
  // 2026-11-11, eight content locales: on Vercel's 8 GB machine even the memory cache is too much (the build was killed
  // in the compile step). Measured with process-group RSS: no cache, one static worker and a 4.5 GiB heap peak at
  // 6.5 GB (compile 5.9, static pages 6.0) instead of 9.1 GB, for about two minutes more build time.
  // 2026-12-29, Enhanced machine (16 GB): the memory cache makes the compile no faster there, so it stays off.
  webpack(config, { dev }) {
    if (!dev) config.cache = process.env.VERCEL === "1" ? false : { type: "memory" };
    return config;
  },

  // Next runs config redirects before the proxy middleware, so a retired URL answers with a single
  // clean 308 rather than chaining through locale negotiation. The public entries come from
  // PERMANENT_ROUTE_ALIASES, which the sitemap and its test read from the same declaration; the app
  // entries send the URLs of the pre-record-model app to their current pages. The last ones repair addresses
  // other sites link wrongly; one of those can lead to a retired URL or one without a locale, and then takes a second hop.
  redirects() {
    return Promise.resolve([
      ...permanentAliasRedirects(PERMANENT_ROUTE_ALIASES, CONTENT_LOCALES),
      ...retiredAppRouteRedirects(),
      ...BROKEN_LINK_REDIRECTS,
    ]);
  },

  rewrites() {
    return Promise.resolve([
      { source: "/api/w/:workspace/v1/files/:id/content", destination: "/api/v1/files/:id/content" },
      { source: "/api/v1/mcp/directory", destination: "/api/mcp/directory" },
    ]);
  },

  headers() {
    return Promise.resolve([
      {
        source: "/:path((?!api/(?:w/[^/]+/)?(?:v1/files/[^/]+/content|messaging/attachments/[^/]+/[^/]+)$).*)",
        headers: [
          { key: "Content-Security-Policy", value: frameAncestorsPolicy(env.APP_MODE) },
          { key: "X-Content-Type-Options", value: "nosniff" },
          ...IMAGE_SOURCE_REPORT_HEADERS,
        ],
      },
      { source: "/:path((?!api/).*)", headers: [...PAGE_HEADERS] },
      {
        source: PUBLIC_FORM_FRAME_SOURCE,
        headers: [
          { key: "Content-Security-Policy", value: PUBLIC_FORM_FRAME_POLICY },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
      {
        source: "/maps/v1/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
      ...[
        "/customermates-film.mp4",
        "/customermates-film-poster-inbox.jpg",
        "/customermates-film-poster-inbox-dark.jpg",
        "/customermates-film-de.mp4",
        "/customermates-film-fr.mp4",
        "/customermates-film-es.mp4",
        "/customermates-film-it.mp4",
        "/images/:path*",
        "/icons/:path*",
      ].map((source) => ({
        source,
        headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }],
      })),
    ]);
  },
};

export default async function configure(phase: string, context: { defaultConfig: NextConfig }) {
  // The production runner serves built CSS and does not ship the source graph.
  if (phase === PHASE_DEVELOPMENT_SERVER || phase === PHASE_PRODUCTION_BUILD) {
    const { generateStyleSources, generatePublicStyles } = await import("@/scripts/generate-style-sources.mjs");
    generateStyleSources(process.cwd(), phase === PHASE_DEVELOPMENT_SERVER);
    await generatePublicStyles(process.cwd(), phase === PHASE_DEVELOPMENT_SERVER);
  }
  const provider = process.env.NEXT_PUBLIC_ERROR_REPORTING_PROVIDER || "vercel";
  if (provider !== "off" && provider !== "vercel")
    throw new Error("NEXT_PUBLIC_ERROR_REPORTING_PROVIDER must be off or vercel");
  let config = nextConfig;
  if (provider === "vercel") {
    const buildId =
      phase === PHASE_PRODUCTION_BUILD
        ? (process.env.ERROR_REPORTING_BUILD_ID ??= randomUUID())
        : phase === PHASE_DEVELOPMENT_SERVER
          ? "local-development"
          : readFileSync(".next/BUILD_ID", "utf8").trim();
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(buildId)) throw new Error("Invalid error reporting build ID");
    const release = process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.ERROR_REPORTING_RELEASE ?? "";
    if (release && !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(release))
      throw new Error("Invalid error reporting release commit");
    config = {
      ...nextConfig,
      generateBuildId: () => Promise.resolve(buildId),
      env: {
        ...nextConfig.env,
        NEXT_PUBLIC_ERROR_REPORTING_PROVIDER: provider,
        NEXT_PUBLIC_ERROR_REPORTING_BUILD_ID: buildId,
        NEXT_PUBLIC_ERROR_REPORTING_RELEASE: release,
      },
    };
  }
  // Vercel BotID only runs on hosted cloud deployments; self-hosted builds keep no challenge rewrites.
  if (env.APP_MODE === "cloud" && env.VERCEL_ENV !== undefined) {
    const { withBotId } = await import("botid/next/config");
    config = withBotId({ ...config, env: { ...config.env, NEXT_PUBLIC_BOT_PROTECTION: "botid" } });
  }
  const composed = withWorkflow(withMDX(withNextIntl(config)));
  return composed(phase, context);
}
