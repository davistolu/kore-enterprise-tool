# Build from the kore-enterprise folder: docker build -f frontend/Dockerfile .
FROM node:22-bookworm-slim AS build
RUN corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile --filter frontend...
RUN pnpm --filter frontend build

# Caddy serves the screens, passes the rest to the API, and gets and renews the HTTPS certificate by itself.
FROM caddy:2-alpine
COPY frontend/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/frontend/dist /srv
