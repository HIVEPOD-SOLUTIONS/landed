# Deploying Landed with Docker

The same setup as Glassbox (`~/glassbox/deploy`): Docker Compose on a single VM, Caddy for HTTPS, and a GitHub Actions
workflow that builds the image, pushes it to Docker Hub and rolls it out over SSH. Landed gets its own VM. Glassbox has a
second route, an AWS-native pipeline (`deploy/aws` there); Landed does not have that one.

**Testnet demo only.** On first start the container creates throwaway testnet accounts, funds them with friendbot and
deploys its own contract. Nothing here holds real money. Never put a key in `.env.vm`, and above all never a mainnet one
(`check-env.sh` refuses a file that has one).

## Three ways to run the same image

| Where | How | Reach it at |
|---|---|---|
| Your own machine | `docker compose up --build`, from the repository's root ([`docker-compose.yml`](../docker-compose.yml)) | http://localhost:4000 (passkeys and the camera work on localhost; a phone needs https) |
| A VM, built on the VM | `docker compose -f docker-compose.vm.yml --env-file .env.vm up -d --build`, from this folder | `https://<DOMAIN>`, through Caddy |
| A VM, built by GitHub | the `deploy` workflow: Docker Hub, then `docker-compose.cd.yml` over SSH | `https://<DOMAIN>`, through Caddy |

## What runs

| Container | What it is |
|---|---|
| `landed` | One image with the whole demo: the API (which also serves the web app), seven simulated checkers, the keeper and the examiner. Started by `scripts/demo.ts`. It runs as the image's unprivileged `node` user, may not gain privileges, and only the API (port 4000) is reachable, and only through Caddy. |
| `caddy` | HTTPS on ports 80 and 443, with a certificate it gets and renews itself. HTTPS is required: browsers only allow passkeys, the camera and the location on HTTPS. |

Both keep 50 MB of log at most (five files of 10 MB); Docker would otherwise keep every line until the disk is full.

## The state

State lives in the `landed-data` volume: the testnet keys, the deployed contract's address, the stored photos and the
SQLite files. **Keep that volume.** If it is removed, the next start deploys a brand-new contract (the old one stays on
testnet). When a new image carries changed contract code, the start upgrades the saved contract in place through its timelock.
If the new code stores its records differently, that would break every existing check, so the start deploys a new contract
instead and keeps the accounts and the token. People who registered as checkers on the old contract register again
(`docs/UPGRADING.md`).

**If this volume was used by the payout product** (before 25 December 2026): the first start of the check product moves
those files into a `payouts-state-…` folder inside the volume and deploys the check contract fresh. Nothing is deleted, and
the payout contract is never upgraded to this one.

**If this volume was filled by an image built before 25 December 2026**, that image ran as root and the files belong to root.
The new image runs as `node` and stops with a permission error. Hand the volume over once (the volume's name is the compose
project's name and `landed-data`: `landed-vm_landed-data` on the VM, `landed_landed-data` for the root file):

```bash
docker compose -f docker-compose.cd.yml --env-file .env.vm stop landed
docker run --rm -v landed-vm_landed-data:/data --user root --entrypoint chown <user>/landed:latest -R node:node /data
IMAGE_PREFIX=<user> docker compose -f docker-compose.cd.yml --env-file .env.vm up -d
```

## 1. The VM, once

1. Linux, 2 vCPU / 2 GB or more (the `landed` container used about 1 GB of memory after running checks, Caddy about 12 MB), Docker with the compose
   plugin, ports 80 and 443 open to the internet, outbound HTTPS to the Stellar testnet (`soroban-testnet.stellar.org`,
   `friendbot.stellar.org`). The image the workflow builds is for `amd64`, which is what GitHub's runners and most VMs are;
   on an ARM VM build there with `docker-compose.vm.yml`.
2. Docker on Ubuntu, with the compose plugin (Docker's own apt method). The older recipe that pipes the key into `apt-key add` fails on
   Ubuntu 26.04, where `apt-key` no longer exists: it leaves a Docker repository nothing can verify (`NO_PUBKEY`) and `docker-ce` has no
   candidate. If that already happened, delete the file it made first:
   `sudo rm /etc/apt/sources.list.d/archive_uri-https_download_docker_com_linux_ubuntu-*.list`.
   ```bash
   sudo install -m 0755 -d /etc/apt/keyrings
   sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
   sudo tee /etc/apt/sources.list.d/docker.sources >/dev/null <<EOF
   Types: deb
   URIs: https://download.docker.com/linux/ubuntu
   Suites: $(. /etc/os-release && echo "${UBUNTU_CODENAME:-$VERSION_CODENAME}")
   Components: stable
   Signed-By: /etc/apt/keyrings/docker.asc
   EOF
   sudo apt update
   sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
   sudo usermod -aG docker "$USER"
   ```
   Log out and back in once (the deploy's SSH user must run `docker` without `sudo`), then `docker compose version` should print a version.
   Installing `docker-ce` alone does not give you `docker compose`: the `docker-compose-plugin` package does.
3. DNS: point a domain at the VM, or use `<vm-ip>.sslip.io` (no DNS needed). On AWS give the instance an Elastic IP first: a plain public
   IP changes when the instance is stopped and started, and the `SSH_HOST` secret and the DNS record would both go stale.
4. On the VM:
   ```bash
   mkdir -p ~/landed
   ```
   Put a filled-in `.env.vm` at `~/landed/.env.vm`, built from `deploy/vm.env.example`. The only required value is `DOMAIN`: the
   host name alone, with no `https://`, no port and no slash.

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

The first push to Docker Hub creates the `<user>/landed` repository, public unless you make it private. The image holds no
secret: the code is public and the keys are made on the VM.

## 3. Deploy

Push to `main`. The `ci` workflow runs the TypeScript checks and tests, the contract tests, an image build and a check of these
deploy files (the compose files, the Caddyfile, `check-env.sh`). When it passes, `deploy` builds the image, pushes
`<user>/landed:<commit sha>` and `latest`, copies `docker-compose.cd.yml`, `Caddyfile`, `check-env.sh` and `wait-for-landed.sh` to `~/landed` on the VM, and
there: checks `.env.vm`, checks the compose file, pulls, restarts and waits for `https://<DOMAIN>/health`: at most 10 minutes, with a
line every 30 seconds about the container. You can also run `deploy` by hand from the Actions tab.

The **first** start takes about 6 minutes (friendbot and the contract deploy). Later starts take about a minute.

Without CI, build on the VM from a checkout instead:

```bash
cd landed/deploy
cp vm.env.example .env.vm   # set DOMAIN
sh check-env.sh .env.vm
docker compose -f docker-compose.vm.yml --env-file .env.vm up -d --build
```

`check-env.sh` is the same check the workflow runs. It names what Caddy or the container would choke on (a `DOMAIN` with a scheme or
a port, Windows line endings, a number that is not one, a setting the image makes for itself), warns when a setting is on two lines
(Docker uses the last one, so an old key left above a new one is dead text that looks as if it counts) and refuses a file that has
anything that looks like a Stellar secret key in it. It never prints a value from the file.

## If the deploy waits and then fails

The workflow's wait says what it found: Landed itself (not healthy, restarting, out of memory), a certificate nobody trusts (Caddy
answers, but with one it made itself), Caddy's certificate (Landed is healthy but Caddy does not answer), or the outside (Caddy
answers on the VM but not from the internet). Then it prints Landed's and Caddy's logs. To look yourself, on the VM:

```bash
cd ~/landed
docker inspect -f '{{.State.Health.Status}} oom={{.State.OOMKilled}} restarts={{.RestartCount}}' landed-vm-landed-1
docker compose -f docker-compose.cd.yml --env-file .env.vm logs --tail 40 landed
docker compose -f docker-compose.cd.yml --env-file .env.vm logs --tail 30 caddy
```

The usual causes, most likely first: `DOMAIN` is a bare IP address (Landed is fine and Caddy's log says `"issuer":"local"`: no public
authority issues a certificate for an IP, so Caddy makes its own and the wait's `curl` refuses it; `check-env.sh` now refuses an IP, and
the fix is a host name that points at the VM in `.env.vm`, such as `landed.example.com` with an A record, or `<ip>.sslip.io` if you have no domain); the domain's DNS does not point at the VM, or ports 80 and 443 are closed in the cloud
firewall (Caddy cannot get its certificate, though Landed is fine); the VM cannot reach `friendbot.stellar.org` or `soroban-testnet.stellar.org`;
the VM has under 2 GB of memory. Nothing is lost when a deploy fails: the volume keeps what the first start made, so run `deploy` again.

## Check it

```bash
curl https://<DOMAIN>/health      # {"ok":true,"demoMode":true,"product":"checks"}
curl https://<DOMAIN>/v1/info     # the contract id, the token, the zones and what is switched on
```

Then open `https://<DOMAIN>`, create an account with a passkey (or use the demo-key link), ask a question and pick **One lies**.
On a phone, open `#/phone-check` first, then **Be a checker** and try a practice check with the camera.

Logs and a shell on the VM:

```bash
cd ~/landed
docker compose -f docker-compose.cd.yml --env-file .env.vm logs -f landed
docker compose -f docker-compose.cd.yml --env-file .env.vm exec landed sh
docker compose -f docker-compose.cd.yml --env-file .env.vm ps     # "healthy" once the first start is done
```

Roll back: re-run `deploy` with an older commit, or on the VM
`TAG=<old sha> IMAGE_PREFIX=<user> docker compose -f docker-compose.cd.yml --env-file .env.vm up -d`.

## Change a setting without a deploy

After editing `.env.vm` on the VM, check it, then recreate only the `landed` container. Its volume, and so its contract, is kept, and it is back in about a minute:

```bash
sh check-env.sh .env.vm
```

```bash
IMG=$(docker inspect -f '{{.Config.Image}}' landed-vm-landed-1) && IMAGE_PREFIX="${IMG%%/landed:*}" TAG="${IMG##*:}" docker compose -f docker-compose.cd.yml --env-file .env.vm up -d --force-recreate landed
```

The compose file builds the image name from `IMAGE_PREFIX` (your Docker Hub user name) and `TAG` (the commit), which the deploy workflow sets. Run by hand without them, `up -d` warns that `IMAGE_PREFIX` is not set, stops with `invalid reference format` while it tries to pull `/landed:latest`, and changes nothing. The line above takes both from the container that is running, so it recreates the same image. To see that the new setting is read, for example the assistant's start line: `docker logs --tail 60 landed-vm-landed-1 | grep -i assistant`.

## Back up and restore the state

The volume holds the demo's throwaway testnet keys, so treat a backup like any secret even though nothing in it is worth money.
Losing it costs only a new contract, so this is optional for a demo, but it keeps the same contract and the same accounts across a move to another VM.

```bash
# back up (the demo can keep running)
docker run --rm -v landed-vm_landed-data:/data:ro -v "$PWD":/backup busybox tar czf /backup/landed-data-$(date +%F).tgz -C /data .

# restore (stop landed first, and use the file's real name)
docker compose -f docker-compose.cd.yml --env-file .env.vm stop landed
docker run --rm -v landed-vm_landed-data:/data busybox sh -c 'rm -rf /data/*'
docker run --rm -v landed-vm_landed-data:/data -v "$PWD":/backup busybox sh -c 'tar xzf /backup/landed-data-2026-12-25.tgz -C /data && chown -R 1000:1000 /data'
IMAGE_PREFIX=<user> docker compose -f docker-compose.cd.yml --env-file .env.vm up -d
```

## Things to know

- **A deploy interrupts checks in flight.** Restarting stops the simulated checkers and the keeper for about a minute. A
  simulated checker keeps its sealed answer in the volume and opens it after the restart. One that misses a deadline during
  the gap is charged and replaced by the contract as usual. Deploy when no one is mid-demo.
- **The demo endpoints are public.** With `DEMO_MODE=true` (needed by the web demo) anyone who opens the site can get test
  tokens, tell a simulated checker to lie, run a hidden test, and create passkey accounts whose fees the sponsor account pays.
  All of it is testnet; a busy public link can use up the sponsor's test XLM. There is no rate limiting.
- **Passkeys are tied to the domain.** A passkey made on `https://<DOMAIN>` only works there. Changing `DOMAIN` means new
  passkeys (the accounts stay on chain, but only the old domain's passkeys can sign for them).
- **Photos are stored in the volume** (in the API's SQLite file) and served to anyone who has a check's link. Checkers are
  told not to photograph faces.
- **Do not set what the image sets.** `LANDED_STATE_DIR`, `API_PORT` and the like are fixed by the image: changing one moves
  the state out of its volume or away from where Caddy looks. `check-env.sh` refuses them.

## What was tested

On 25 December 2026, on Linux with Docker 29 and Compose 5, from a clean build of the image: 39 checks, all passed. They ran the root
`docker-compose.yml` and `docker-compose.cd.yml` side by side, the second behind Caddy at `https://localhost` with Caddy's own
local certificate (a laptop has no public domain). In that run:

- The image builds, runs as `node` (uid 1000) and owns `/data`; both containers reported `healthy`; the log had no permission
  errors and the web app was not rebuilt at start. The first start took 6 to 7 minutes from `up` to an answered `/health` (two stacks were starting at once, both
  asking friendbot); a restart or a `down` and `up` took 57 to 58 seconds and kept the same contract, the same checks and all seven checkers.
- Through Caddy: the web app over https with gzip, plain http redirected to https, `/health`, `/v1/info`, and the x402 route
  answering `402` with links that begin `https://localhost:18443/`, built from Caddy's forwarded host and protocol.
- A live check's page streamed through Caddy as it happened (the first event after 0.4 seconds, 14 events over 75 seconds), so
  `flush_interval -1` does its job. A `liar` and a `normal` smoke scenario passed inside the containers.
- A volume owned by root is refused with a permission error, and the `chown` above fixes it.
- Memory after running checks: about 1.0 GB for `landed`, 12 MB for Caddy.

That run did not cover the GitHub Actions workflows, Docker Hub, a real VM or an ARM machine. **The first three have been run since,
on 26 December 2026**, from what GitHub's public API and the site itself show (read-only, nothing was logged in): `ci` and `deploy` both
ran and succeeded on the commits `1e94e93`, `e72459b` and `69de86c` (deploy runs 14, 15 and 16), which means the image was built and pushed
to Docker Hub, pulled on an Ubuntu 26.04 EC2 VM, started, and answered through Caddy at `https://landed.hivepoddigitalsolutions.tech`: `/health` and
`/v1/info` both returned 200 with a certificate the client accepted (curl's verify result 0), which is Let's Encrypt's.
The way there was not smooth, and the log of it is the reason several checks exist: the first deploys failed on an unreadable
`SSH_PRIVATE_KEY` secret, then on `DOMAIN` being a bare IP address (Caddy then makes its own certificate; `check-env.sh` now refuses an IP). The
first start on a new VM took about 6 minutes, as measured here.
Still not run: an ARM machine, and the Circle-USDC instance (it was not carried over from the payout product). `.github/workflows/ci.yml`
checks the deploy files with the same commands that were run here.

## x402 and the gateway on the VM

The x402 route (`POST /v1/agent/checks`) builds its resource and status links from the request's forwarded headers, which Caddy sets, so nothing has to be configured (the test above checked this). To force a public address, set `PUBLIC_URL` (for example `https://landed.example.com`) in `.env.vm`.

The gateway account and its float of test tokens live in the state volume like every other key, and are created by the same first-start setup. A `docker compose down -v` throws them away with the rest of the state; a plain `down` keeps them. The gateway fronts one fee per paid request from that float, so keep an eye on it on a long-running server (`GET /v1/info` shows the account, and `npm run smoke -- x402` exercises it).
