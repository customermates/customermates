FROM node:24-bookworm-slim AS base
WORKDIR /app
RUN apt-get update -y && apt-get install -y --no-install-recommends openssl ca-certificates git && rm -rf /var/lib/apt/lists/*
ENV DATABASE_URL=postgresql://postgres:postgres@localhost:5432/postgres

FROM base AS deps
COPY package.json yarn.lock ./
COPY prisma.config.ts ./prisma.config.ts
COPY prisma ./prisma
COPY patches ./patches
RUN yarn install --frozen-lockfile --network-timeout 600000

FROM base AS builder
ENV APP_MODE=self-hosted
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# The runner starts as the node user and reads these files as root-owned copies; a checkout made with a strict umask
# has them readable by its owner only. node_modules comes from the install above and is readable already.
RUN find /app -path /app/node_modules -prune -o -exec chmod a+rX {} +
# The image ships the packages installed for its own platform, so its licence inventory is generated from them here.
RUN node scripts/licenses/third-party-licenses.mjs
RUN yarn build
# The preview tool for the email templates runs on a developer's machine only. It is 520 MB on disk and 150 MB of every
# download.
RUN rm -rf node_modules/@react-email/preview-server node_modules/react-email

FROM base AS runner
ENV APP_MODE=self-hosted
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV CHECKPOINT_DISABLE=1
ENV NPM_CONFIG_UPDATE_NOTIFIER=false
ENV DOTENV_CONFIG_QUIET=true
ENV _FUMADOCS_MDX=1
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/yarn.lock ./yarn.lock
COPY --from=builder /app/LICENSE.md ./LICENSE.md
COPY --from=builder /app/LICENSING.md ./LICENSING.md
COPY --from=builder /app/NOTICE ./NOTICE
COPY --from=builder /app/TRADEMARK.md ./TRADEMARK.md
COPY --from=builder /app/ee/LICENSE.md ./ee/LICENSE.md
COPY --from=builder /app/THIRD_PARTY_LICENSES.md ./THIRD_PARTY_LICENSES.md
COPY --from=builder /app/THIRD_PARTY_NOTICES.md ./THIRD_PARTY_NOTICES.md
COPY --from=builder /app/tsconfig.json ./tsconfig.json
COPY --from=builder /app/next.config.ts ./next.config.ts
COPY --from=builder /app/env.ts ./env.ts
COPY --from=builder /app/core/config/brand.ts ./core/config/brand.ts
COPY --from=builder /app/core/config/environment.ts ./core/config/environment.ts
COPY --from=builder /app/core/config/request-origin.ts ./core/config/request-origin.ts
COPY --from=builder /app/core/config/page-headers.ts ./core/config/page-headers.ts
COPY --from=builder /app/core/config/public-form-frame.ts ./core/config/public-form-frame.ts
COPY --from=builder /app/core/config/image-source-report.ts ./core/config/image-source-report.ts
COPY --from=builder /app/core/seo/permanent-redirects.ts ./core/seo/permanent-redirects.ts
COPY --from=builder /app/core/seo/route-aliases.ts ./core/seo/route-aliases.ts
COPY --from=builder /app/core/seo/trailing-punctuation-redirect.ts ./core/seo/trailing-punctuation-redirect.ts
COPY --from=builder /app/core/navigation/workspace-paths.ts ./core/navigation/workspace-paths.ts
COPY --from=builder /app/features/record-file-index/record-file-parser-packages.ts ./features/record-file-index/record-file-parser-packages.ts
COPY --from=builder /app/i18n ./i18n
COPY --from=builder /app/instrumentation.ts ./instrumentation.ts
COPY --from=builder /app/prisma.config.ts ./prisma.config.ts
COPY --from=builder /app/public ./public
COPY --from=builder /app/app ./app
COPY --from=builder --chown=node:node /app/.next ./.next
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/generated ./generated
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/core/fumadocs ./core/fumadocs
COPY --from=builder /app/features/templates/bundles ./features/templates/bundles
COPY --from=builder /app/scripts/self-hosted-scheduler.mjs ./scripts/self-hosted-scheduler.mjs
RUN chown node:node /app
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=180s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:4000/api/v1/openapi').then((response) => process.exit(response.ok ? 0 : 1), () => process.exit(1))"]
# Heap: NODE_HEAP_MB when set, otherwise three quarters of the container's memory limit, so background work fails
# inside the heap instead of the container being killed; no limit set keeps Node's default.
# Scheduled jobs: the scheduler next to the app calls /api/cron with CRON_SECRET; without one in .env the container
# makes its own random secret, so date automations, digests and Trash cleanup run without any setup.
# SELF_HOSTED_SCHEDULER=off is for operators who call the routes themselves: then the script only writes the ready lines.
CMD ["sh", "-c", "limit=$(cat /sys/fs/cgroup/memory.max 2>/dev/null || echo max); if [ -z \"${NODE_HEAP_MB:-}\" ] && [ \"$limit\" != max ]; then NODE_HEAP_MB=$((limit * 3 / 4 / 1048576)); fi; if [ -n \"${NODE_HEAP_MB:-}\" ]; then export NODE_OPTIONS=\"${NODE_OPTIONS:-} --max-old-space-size=$NODE_HEAP_MB\"; fi; case \"${SELF_HOSTED_SCHEDULER:-on}\" in off|OFF|Off|false|FALSE|False|0) node scripts/self-hosted-scheduler.mjs --ready-lines-only & ;; *) if [ -z \"${CRON_SECRET:-}\" ]; then CRON_SECRET=$(node -p \"require('node:crypto').randomBytes(32).toString('hex')\"); export CRON_SECRET; fi; node scripts/self-hosted-scheduler.mjs & ;; esac; npx prisma migrate deploy && yarn workflow:setup && exec yarn start"]
