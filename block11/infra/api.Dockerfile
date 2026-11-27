FROM node:22-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
COPY api/package.json api/package.json
COPY web/package.json web/package.json
RUN npm ci --no-audit --no-fund
COPY api api
RUN npm run build -w @luma/api
ENV NODE_ENV=production
WORKDIR /app/api
USER node
EXPOSE 3011
CMD ["node", "dist/src/server.js"]
