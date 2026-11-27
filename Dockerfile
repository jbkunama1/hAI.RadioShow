# Stage 1: Build client bundle and server bundle
FROM node:22-bookworm-slim AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

# Stage 2: Minimal production runtime with ffmpeg & zip for audio synthesis and show bundles
FROM node:22-bookworm-slim AS runner

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    zip \
    curl \
    ca-certificates \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/public ./public
COPY --from=builder /app/agent ./agent

RUN mkdir -p /app/output /app/data

ENV NODE_ENV=production
ENV PORT=8765
ENV DATA_DIR=/app/data
ENV SELF_HOSTED=true
ENV DAILY_QUOTA_LIMIT=0

EXPOSE 8765

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD curl -fsS http://localhost:8765/api/health || exit 1

CMD ["node", "dist/server.cjs"]
