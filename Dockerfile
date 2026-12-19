# syntax=docker/dockerfile:1.7
# ---------------------------------------------------------------------------
# API do Marketplace (Fastify + Prisma + SQL Server)
#
#   docker build -t marketplace-api .
#   docker build --build-arg INSTALL_CLAMAV=false -t marketplace-api .   # sem antivírus
# ---------------------------------------------------------------------------
ARG NODE_VERSION=22

# ---------- deps: dependências completas (build + prisma CLI) ----------
FROM node:${NODE_VERSION}-bookworm-slim AS deps
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund

# ---------- build: compila TypeScript e gera o Prisma Client ----------
FROM deps AS build
COPY prisma ./prisma
RUN npx prisma generate
COPY tsconfig.json ./
COPY src ./src
RUN npx tsc

# ---------- migrate: imagem usada só para `prisma migrate deploy` ----------
FROM deps AS migrate
COPY prisma ./prisma
CMD ["npx", "prisma", "migrate", "deploy"]

# ---------- prod-deps: somente dependências de runtime ----------
FROM deps AS prod-deps
COPY prisma ./prisma
RUN npx prisma generate && npm prune --omit=dev --no-audit --no-fund

# ---------- runtime ----------
FROM node:${NODE_VERSION}-bookworm-slim AS runtime
ARG INSTALL_CLAMAV=true
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3333 \
    STORAGE_DIR=/data \
    NODE_OPTIONS=--enable-source-maps
WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl ca-certificates tini \
    && if [ "$INSTALL_CLAMAV" = "true" ]; then \
         apt-get install -y --no-install-recommends clamav clamav-freshclam \
         && mkdir -p /var/lib/clamav && chown -R node:node /var/lib/clamav; \
       fi \
    && rm -rf /var/lib/apt/lists/*

COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json ./
COPY --chown=node:node prisma ./prisma

RUN mkdir -p /data/uploads/images /data/uploads/models /data/.upload-owners /data/.upload-staging \
    && chown -R node:node /data
VOLUME ["/data"]

USER node
EXPOSE 3333

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3333)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "dist/server.js"]
