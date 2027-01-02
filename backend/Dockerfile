# Build context is the repo root (see fly.backend.toml and
# .github/workflows/backend.yml), since this needs shared/ and the root
# lockfile alongside backend/.
FROM node:24-slim AS builder
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
# able:begin observability
COPY observability/fingerprint ./observability/fingerprint
# able:end
COPY frontend/package.json frontend/
COPY backend/package.json backend/
RUN npm ci
COPY shared ./shared
COPY backend ./backend
RUN npm run build --workspace=shared && npm run build --workspace=backend
# The runtime image copies node_modules, so leave out what only builds need.
RUN npm prune --omit=dev

FROM node:24-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production PORT=8080
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/shared ./shared
# able:begin observability
COPY --from=builder /app/observability/fingerprint ./observability/fingerprint
# able:end
COPY --from=builder /app/backend/dist ./backend/dist
# able:begin postgres
COPY --from=builder /app/backend/migrations ./backend/migrations
# able:end
COPY --from=builder /app/backend/package.json ./backend/package.json
EXPOSE 8080
# able:begin observability
# Preload OpenTelemetry before the app, so it can patch http, pg and pino
# (see backend/src/telemetry.ts).
ENV NODE_OPTIONS="--import=/app/backend/dist/telemetry.js"
# able:end
# Stack traces name the TypeScript source, through the maps tsc writes.
CMD ["node", "--enable-source-maps", "backend/dist/main.js"]
