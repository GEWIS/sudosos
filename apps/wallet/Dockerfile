FROM node:24-bookworm-slim AS build
WORKDIR /workspace
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/backoffice/package.json apps/backoffice/
COPY apps/wallet/package.json apps/wallet/
COPY packages/api/package.json packages/api/
COPY packages/auth/package.json packages/auth/
COPY packages/eslint-config/package.json packages/eslint-config/
COPY packages/i18n/package.json packages/i18n/
COPY packages/ledger/package.json packages/ledger/
COPY packages/ui/package.json packages/ui/
RUN corepack enable && pnpm --filter @sudosos/wallet... --filter @sudosos/backoffice... install --frozen-lockfile

COPY . .
ARG VITE_APP_TREASURER_EMAIL
ARG VITE_APP_SECRETARY_EMAIL
ARG VITE_APP_PRIVACY_EMAIL
ARG GIT_COMMIT_BRANCH
ARG GIT_COMMIT_SHA
RUN test -n "$VITE_APP_TREASURER_EMAIL" && test -n "$VITE_APP_SECRETARY_EMAIL" && test -n "$VITE_APP_PRIVACY_EMAIL" && VITE_WALLET_TRIAL=true pnpm --filter @sudosos/wallet exec vite build --base=/wallet-trial-assets/

RUN VITE_WALLET_TRIAL=true VITE_APP_TREASURER_EMAIL="$VITE_APP_TREASURER_EMAIL" pnpm --filter @sudosos/backoffice exec vite build --base=/wallet-trial-assets/backoffice/

FROM caddy:2-alpine
COPY apps/wallet/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /workspace/apps/wallet/dist/ /srv/wallet-trial-assets/
RUN mv /srv/wallet-trial-assets/index.html /srv/index.html
COPY --from=build /workspace/apps/backoffice/dist/ /srv/wallet-trial-assets/backoffice/
RUN mv /srv/wallet-trial-assets/backoffice/index.html /srv/backoffice.html
EXPOSE 80
