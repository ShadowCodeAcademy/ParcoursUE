FROM node:22-slim

ENV NODE_ENV=production \
    npm_config_update_notifier=false

RUN apt-get update \
 && apt-get install -y --no-install-recommends curl bash \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force

COPY src ./src
COPY scripts ./scripts
COPY tests ./tests
COPY data ./data
COPY LICENSE ./

EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=10 \
  CMD curl -fsS http://127.0.0.1:3000/health || exit 1

CMD ["node", "src/server.js"]
