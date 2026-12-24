# One image runs the whole Landed demo: the API (which also serves the web app), two provider agents,
# the attestors, the keeper and the simulated bank, started by scripts/demo.ts. TESTNET ONLY.
# State (throwaway testnet keys, SQLite) lives in /data, a volume, so restarts keep the same contract.
# The contract is not compiled here: the reviewed WASM in artifacts/ is used as it is.
FROM node:22.17-bookworm-slim

WORKDIR /app

# Dependencies first, so code changes do not reinstall them.
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY services/api/package.json services/api/
COPY services/attestor/package.json services/attestor/
COPY services/keeper/package.json services/keeper/
COPY services/mock-bank/package.json services/mock-bank/
COPY services/provider/package.json services/provider/
COPY apps/web/package.json apps/web/
RUN npm ci --no-audit --no-fund

COPY . .
RUN npm run build:web

ENV NODE_ENV=production \
    LANDED_STATE_DIR=/data \
    API_HOST=0.0.0.0 \
    NODE_NO_WARNINGS=1
VOLUME /data
EXPOSE 4000

HEALTHCHECK --interval=15s --timeout=5s --start-period=300s --retries=4 \
  CMD node -e "fetch('http://127.0.0.1:4000/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"

CMD ["node", "--import", "tsx", "scripts/demo.ts"]
