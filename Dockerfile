# One image runs the whole Landed demo: the API (which also serves the web app), seven simulated
# checkers, the keeper and the examiner, started by scripts/demo.ts. TESTNET ONLY.
# State (throwaway testnet keys, SQLite) lives in /data, a volume, so restarts keep the same contract.
# The contract is not compiled here: the reviewed WASM in artifacts/ is used as it is.
FROM node:22.17-bookworm-slim

WORKDIR /app

# Dependencies first, so code changes do not reinstall them.
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY services/api/package.json services/api/
COPY services/checker/package.json services/checker/
COPY services/examiner/package.json services/examiner/
COPY services/keeper/package.json services/keeper/
COPY apps/web/package.json apps/web/
RUN npm ci --no-audit --no-fund

COPY . .
RUN npm run build:web

ENV NODE_ENV=production \
    LANDED_STATE_DIR=/data \
    API_HOST=0.0.0.0 \
    NODE_NO_WARNINGS=1

# Run as the image's own unprivileged user. /data is created and handed over before VOLUME, so a new
# volume starts out owned by that user. (A volume an older, root-run image already filled keeps its
# owner: deploy/README.md says how to hand it over.)
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 4000

# The first start creates and funds its testnet accounts, which takes about six minutes.
HEALTHCHECK --interval=15s --timeout=5s --start-period=600s --retries=4 \
  CMD node -e "fetch('http://127.0.0.1:4000/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"

CMD ["node", "--import", "tsx", "scripts/demo.ts"]
