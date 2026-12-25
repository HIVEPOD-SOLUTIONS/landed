# Deploying Landed on one VM

The same setup as Glassbox (`~/glassbox/deploy`): Docker Compose on a single VM, Caddy for HTTPS, and a GitHub Actions
workflow that builds the image, pushes it to Docker Hub and rolls it out over SSH. Landed gets its own VM.

**Testnet demo only.** On first start the container creates throwaway testnet accounts, funds them with friendbot and
deploys its own contract. Nothing here holds real money. Never put a mainnet key in `.env.vm`.

## What runs

| Container | What it is |
|---|---|
| `landed` | One image with the whole demo: the API (which also serves the web app), seven simulated checkers, the keeper and the examiner. Started by `scripts/demo.ts`. Only the API (port 4000) is reachable, and only through Caddy. |
| `caddy` | HTTPS on ports 80 and 443, with a certificate it gets and renews itself. HTTPS is required: browsers only allow passkeys and the camera on HTTPS. |

State lives in the `landed-data` volume: the testnet keys, the deployed contract's address, the stored photos and the
SQLite files. **Keep that volume.** If it is removed, the next start deploys a brand-new contract (the old one stays on
testnet). When a new image carries changed contract code, the start upgrades the saved contract in place through its timelock.
If the new code stores its records differently, that would break every existing check, so the start deploys a new contract
instead and keeps the accounts and the token. People who registered as checkers on the old contract register again
(`docs/UPGRADING.md`).

**If this volume was used by the payout product** (before 25 December 2026): the first start of the check product moves
those files into a `payouts-state-…` folder inside the volume and deploys the check contract fresh. Nothing is deleted, and
the payout contract is never upgraded to this one.

## 1. The VM, once

1. Linux, 2 vCPU / 2 GB or more, Docker with the compose plugin, ports 80 and 443 open to the internet, outbound HTTPS
   to the Stellar testnet (`soroban-testnet.stellar.org`, `friendbot.stellar.org`).
2. DNS: point a domain at the VM, or use `<vm-ip>.sslip.io` (no DNS needed).
3. On the VM:
   ```bash
   mkdir -p ~/landed
   ```
   Put a filled-in `.env.vm` at `~/landed/.env.vm`, built from `deploy/vm.env.example`. The only required value is `DOMAIN`.

## 2. GitHub, once

In the `HIVEPOD-SOLUTIONS/landed` repository: Settings > Secrets and variables > Actions. These are the same names Glassbox uses,
so the same Docker Hub account works.

| Where | Name | Value |
|---|---|---|
| Secret | `DOCKER_USERNAME` | Docker Hub username |
| Secret | `DOCKER_PASSWORD` | Docker Hub access token (Account settings > Personal access tokens, read/write) |
| Secret | `SSH_HOST` | the Landed VM's public IP or hostname |
| Secret | `SSH_USERNAME` | the VM login user (in the `docker` group) |
| Secret | `SSH_PRIVATE_KEY` | private key (whole file) whose public half is in that user's `~/.ssh/authorized_keys` |

## 3. Deploy

Push to `main`. The `ci` workflow runs the TypeScript checks and tests, the contract tests and an image build. When it passes,
`deploy` builds the image, pushes `<user>/landed:<commit sha>` and `latest`, copies `docker-compose.cd.yml` and `Caddyfile` to
`~/landed` on the VM, pulls, restarts and waits for `https://<DOMAIN>/health`. You can also run `deploy` by hand from the Actions tab.

The **first** start takes about 6 minutes (friendbot and the contract deploy). Later starts take under a minute.

Without CI, build on the VM from a checkout instead:

```bash
cd landed/deploy
cp vm.env.example .env.vm   # set DOMAIN
docker compose -f docker-compose.vm.yml --env-file .env.vm up -d --build
```

## Check it

```bash
curl https://<DOMAIN>/health      # {"ok":true,"demoMode":true}
curl https://<DOMAIN>/demo/info   # the contract id and token
```

Then open `https://<DOMAIN>`, create an account with a passkey (or use the demo-key link), ask a question and pick **One lies**.
On a phone, open **Be a checker** and try a practice check with the camera.

Logs and a shell on the VM:

```bash
cd ~/landed
docker compose -f docker-compose.cd.yml --env-file .env.vm logs -f landed
docker compose -f docker-compose.cd.yml --env-file .env.vm exec landed sh
```

Roll back: re-run `deploy` with an older commit, or on the VM
`TAG=<old sha> IMAGE_PREFIX=<user> docker compose -f docker-compose.cd.yml --env-file .env.vm up -d`.

## Things to know

- **A deploy interrupts checks in flight.** Restarting stops the simulated checkers and the keeper for under a minute. A
  simulated checker keeps its sealed answer in the volume and opens it after the restart. One that misses a deadline during
  the gap is charged and replaced by the contract as usual. Deploy when no one is mid-demo.
- **The demo endpoints are public.** With `DEMO_MODE=true` (needed by the web demo) anyone who opens the site can get test
  tokens, tell a simulated checker to lie, run a hidden test, and create passkey accounts whose fees the sponsor account pays.
  All of it is testnet; a busy public link can use up the sponsor's test XLM. There is no rate limiting.
- **Passkeys are tied to the domain.** A passkey made on `https://<DOMAIN>` only works there. Changing `DOMAIN` means new
  passkeys (the accounts stay on chain, but only the old domain's passkeys can sign for them).
- **Photos are stored in the volume** (in the API's SQLite file) and served to anyone who has a check's link. Checkers are
  told not to photograph faces.

## What was tested

The image and both compose files were first built and run locally behind Caddy over HTTPS on 24 December 2026, with the
payout product. The check product uses the same files with the service list changed; see the README's testnet proof for
what was run on this build.

Not yet run: the GitHub Actions workflows themselves (they need the secrets above) and a real VM with a public domain.

## x402 and the gateway on the VM

The x402 route (`POST /v1/agent/checks`) builds its resource and status links from the request's forwarded headers, which Caddy sets, so nothing has to be configured. To force a public address, set `PUBLIC_URL` (for example `https://landed.example.com`) in `.env.vm`.

The gateway account and its float of test tokens live in the state volume like every other key, and are created by the same first-start setup. A `docker compose down -v` throws them away with the rest of the state; a plain `down` keeps them. The gateway fronts one fee per paid request from that float, so keep an eye on it on a long-running server (`GET /v1/info` shows the account, and `npm run smoke -- x402` exercises it).
