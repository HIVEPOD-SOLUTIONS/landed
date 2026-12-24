# Deploying Landed on one VM

The same setup as Glassbox (`~/glassbox/deploy`): Docker Compose on a single VM, Caddy for HTTPS, and a GitHub Actions
workflow that builds the image, pushes it to Docker Hub and rolls it out over SSH. Landed gets its own VM.

**Testnet demo only.** On first start the container creates throwaway testnet accounts, funds them with friendbot and
deploys its own contract. Nothing here holds real money. Never put a mainnet key in `.env.vm`.

## What runs

| Container | What it is |
|---|---|
| `landed` | One image with the whole demo: the API (which also serves the web app), provider agents A and B, three attestors, the keeper and the simulated bank. Started by `scripts/demo.ts`. Only the API (port 4000) is reachable, and only through Caddy. |
| `caddy` | HTTPS on ports 80 and 443, with a certificate it gets and renews itself. HTTPS is required: browsers only allow passkeys on HTTPS. |

State lives in the `landed-data` volume: the testnet keys, the deployed contract's address and the SQLite files.
**Keep that volume.** If it is removed, the next start deploys a brand-new contract (the old one stays on testnet).
When a new image carries changed contract code, the start upgrades the saved contract in place through its timelock.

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

The **first** start takes about 3 minutes (friendbot and the contract deploy). Later starts take under a minute.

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

Then open `https://<DOMAIN>`, create an account with a passkey (or use the demo-key link), send a payout and press **Kill provider A**.

Logs and a shell on the VM:

```bash
cd ~/landed
docker compose -f docker-compose.cd.yml --env-file .env.vm logs -f landed
docker compose -f docker-compose.cd.yml --env-file .env.vm exec landed sh
```

Roll back: re-run `deploy` with an older commit, or on the VM
`TAG=<old sha> IMAGE_PREFIX=<user> docker compose -f docker-compose.cd.yml --env-file .env.vm up -d`.

## Things to know

- **A deploy interrupts payouts in flight.** Restarting stops the provider agents for about 40 seconds. A provider that misses its
  deadline during that gap is failed over and penalised by the contract as usual, and the backup completes the payout (seen in the
  local test below). Deploy when no one is mid-demo.
- **The demo endpoints are public.** With `DEMO_MODE=true` (needed by the web demo) anyone who opens the site can press
  Kill provider, get test tokens, and create passkey accounts whose deploy fees the sponsor account pays. All of it is testnet;
  friendbot refills are free, but a busy public link can use up the sponsor's test XLM. There is no rate limiting.
- **Passkeys are tied to the domain.** A passkey made on `https://<DOMAIN>` only works there. Changing `DOMAIN` means new passkeys
  (the accounts stay on chain, but only the old domain's passkeys can sign for them).

## What was tested

On 24 December 2026, on a development machine (not a cloud VM): the image built, and `docker-compose.vm.yml` with Caddy (ports moved
to 8080/8443 because port 80 was taken locally) started on a fresh volume, deployed a new testnet contract and answered over HTTPS
in about 3 minutes. Through Caddy: the landing page, fonts, `/health`, `/demo/info`, the live update stream, and a passkey sender's
full path (create account, sign in, wrong passkey refused, test tokens, quote, payout locked with the passkey, sponsored fee). After
`docker compose restart landed` the same contract came back and the in-flight payout failed over and settled.

Not yet run: the GitHub Actions workflows themselves (they need the secrets above) and a real VM with a public domain.
