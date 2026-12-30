FROM node:24-bookworm-slim AS build
WORKDIR /workspace
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/pos/package.json apps/pos/
COPY packages/api/package.json packages/api/
COPY packages/eslint-config/package.json packages/eslint-config/
COPY packages/i18n/package.json packages/i18n/
COPY packages/ui/package.json packages/ui/
RUN corepack enable && pnpm --filter @sudosos/pos... install --frozen-lockfile

COPY . .
ARG APP_VERSION
RUN pnpm --filter @sudosos/pos exec vite build --base=/pos/

FROM caddy:2-alpine
COPY apps/pos/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /workspace/apps/pos/dist/ /srv/
EXPOSE 80
