FROM node:22-slim AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable

FROM base AS build
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/realtime/package.json apps/realtime/
RUN pnpm install --frozen-lockfile --filter @nearspace/realtime...

COPY packages/shared packages/shared
COPY apps/realtime apps/realtime
RUN pnpm --filter @nearspace/realtime build
RUN pnpm --filter @nearspace/realtime --prod deploy /out

FROM node:22-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=2567
COPY --from=build /out/node_modules ./node_modules
COPY --from=build /out/package.json ./package.json
COPY --from=build /app/apps/realtime/dist ./dist
USER node
EXPOSE 2567
CMD ["node", "dist/index.js"]
