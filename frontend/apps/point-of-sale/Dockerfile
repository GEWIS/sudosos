# Build in a different image to keep the target image clean
FROM node:24 AS build
RUN npm install -g pnpm@12.8.1
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc .prettierrc.js ./
COPY packages/sudosos-client/package.json packages/sudosos-client/
COPY frontend/lib/common/package.json frontend/lib/common/
COPY frontend/lib/themes/package.json frontend/lib/themes/
COPY frontend/apps/point-of-sale/package.json frontend/apps/point-of-sale/
RUN HUSKY=0 pnpm install --frozen-lockfile --filter '@sudosos/point-of-sale...'
COPY packages/sudosos-client/ packages/sudosos-client/
COPY frontend/lib/common/ frontend/lib/common/
COPY frontend/lib/themes/ frontend/lib/themes/
COPY frontend/apps/point-of-sale/ frontend/apps/point-of-sale/
# CI (docker-release-trusted) writes the build .env to the repository root; .en[v] is optional
COPY .en[v] frontend/apps/point-of-sale/
ARG GIT_COMMIT_BRANCH
ENV VITE_GIT_COMMIT_BRANCH=${GIT_COMMIT_BRANCH}
ARG GIT_COMMIT_SHA
ENV VITE_GIT_COMMIT_SHA=${GIT_COMMIT_SHA}
RUN pnpm --filter '@sudosos/point-of-sale...' build

# The target image that will be run
FROM caddy:alpine AS target
WORKDIR /srv
COPY frontend/apps/point-of-sale/docker/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/frontend/apps/point-of-sale/dist/ /srv
