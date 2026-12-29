# The backend. It sits here because the build needs the shared packages and pnpm-lock.yaml: docker build .
FROM node:22-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
RUN corepack enable
WORKDIR /app
COPY . .
# The office programs aren't part of the cloud, so only what the API needs is installed.
RUN pnpm install --frozen-lockfile --filter backend...
RUN pnpm --filter @kore/contracts --filter @kore/link build && pnpm --filter backend build
RUN pnpm --filter backend deploy --prod --legacy /out

# Runs once before each new version starts, to bring the database up to date.
FROM build AS migrate
WORKDIR /app/backend
USER node
CMD ["node_modules/.bin/prisma", "migrate", "deploy"]

FROM node:22-bookworm-slim AS api
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates tini && rm -rf /var/lib/apt/lists/* && install -d -o node -g node /files
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /out .
USER node
EXPOSE 4100
HEALTHCHECK --interval=20s --timeout=5s --start-period=30s CMD ["node", "-e", "fetch('http://127.0.0.1:4100/api/v1/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
ENTRYPOINT ["tini", "--"]
CMD ["node", "dist/main.js"]
