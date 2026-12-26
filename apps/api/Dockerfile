FROM node:26.15.1-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && npm install -g pnpm@11.25.0
WORKDIR /app

FROM base AS build
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --prod=false
COPY apps/api/ apps/api/
COPY apps/web/ apps/web/
RUN pnpm db:generate && pnpm build

# Retain Prisma CLI and its TypeScript config for startup migrations.
FROM base AS runtime
COPY --chown=node:node --from=build /app /app
USER node
WORKDIR /app/apps/api
CMD ["sh", "-c", "../../node_modules/.bin/prisma migrate deploy && exec node dist/main.js"]
