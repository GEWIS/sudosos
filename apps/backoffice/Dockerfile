FROM node:24-bookworm-slim AS build
WORKDIR /workspace
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/backoffice/package.json apps/backoffice/
COPY packages/api/package.json packages/api/
COPY packages/auth/package.json packages/auth/
COPY packages/eslint-config/package.json packages/eslint-config/
COPY packages/i18n/package.json packages/i18n/
COPY packages/ledger/package.json packages/ledger/
COPY packages/ui/package.json packages/ui/
RUN corepack enable && pnpm --filter @sudosos/backoffice... install --frozen-lockfile

COPY . .
ARG VITE_APP_TREASURER_EMAIL
ARG APP_VERSION
ARG GIT_COMMIT_BRANCH
ARG GIT_COMMIT_SHA
RUN test -n "$VITE_APP_TREASURER_EMAIL" && VITE_WALLET_TRIAL=true pnpm --filter @sudosos/backoffice exec vite build

FROM caddy:2-alpine
COPY apps/backoffice/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /workspace/apps/backoffice/dist/ /srv/backoffice/
EXPOSE 80
