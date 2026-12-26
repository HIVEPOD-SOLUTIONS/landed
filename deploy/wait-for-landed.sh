#!/bin/sh
# Waits for a freshly started Landed to answer through Caddy, and says what it is doing while it waits.
#
#   DOMAIN=landed.example.com COMPOSE="docker compose -f docker-compose.cd.yml --env-file .env.vm" sh wait-for-landed.sh
#
# Exit status 0 as soon as https://$DOMAIN/health answers. Exit status 1 after WAIT_S seconds (default 600), a limit
# that holds however slowly connections fail, with what to look at: Landed, Caddy's certificate, or DNS and the firewall.
# The first start makes accounts, funds them and deploys the contract, which takes about 6 minutes; the later ones about one.
# The deploy workflow runs this on the VM after `up -d`. STEP_S and SAY_S (seconds) exist so the tests can be quick.

: "${DOMAIN:?DOMAIN is not set}"
: "${COMPOSE:?COMPOSE is not set}"
WAIT_S="${WAIT_S:-600}"
STEP_S="${STEP_S:-5}"
SAY_S="${SAY_S:-30}"
url="https://${DOMAIN}/health"

# What Docker says about the landed container: running or not, its health check, restarts and whether it ran out of memory.
cid() { $COMPOSE ps -q landed 2>/dev/null | head -n 1; }
state() {
  docker inspect -f '{{.State.Status}}, health {{if .State.Health}}{{.State.Health.Status}}{{else}}unknown{{end}}, restarted {{.RestartCount}} times, out of memory {{.State.OOMKilled}}' "$(cid)" 2>/dev/null || echo "not found"
}
health() { docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{end}}' "$(cid)" 2>/dev/null; }

start="$(date +%s)"
say_at="$SAY_S"
echo "Waiting up to $((WAIT_S / 60)) minutes for $url ..."
while :; do
  elapsed=$(( $(date +%s) - start ))
  curl -fsS --connect-timeout 5 --max-time 8 "$url" >/dev/null 2>&1
  rc=$?
  if [ "$rc" -eq 0 ]; then
    echo "Landed answered after ${elapsed}s"
    exit 0
  fi
  [ "$elapsed" -ge "$WAIT_S" ] && break
  if [ "$elapsed" -ge "$say_at" ]; then
    echo "  ${elapsed}s: landed is $(state). Last log line: $($COMPOSE logs --no-color --tail 1 landed 2>/dev/null | cut -c1-160)"
    say_at=$((say_at + SAY_S))
  fi
  sleep "$STEP_S"
done

echo "ERROR: $url did not answer in ${WAIT_S}s. Landed is $(state)."
# Is Landed itself fine and only the public side broken? Ask Caddy from this machine, which skips DNS and the firewall.
# curl's last status (rc) says how the public try failed: 60 and 51 are a certificate it does not trust, which is what
# Caddy's own certificate looks like (its log says "issuer":"local": DOMAIN is an IP address, localhost or a .local name).
if [ "$(health)" != "healthy" ]; then
  echo "Landed is not healthy yet or has stopped: read its log below (friendbot or the Stellar RPC out of reach, or too little memory)."
elif [ "$rc" -eq 60 ] || [ "$rc" -eq 51 ] || $COMPOSE logs --no-color --tail 200 caddy 2>/dev/null | grep -q '"issuer":"local"'; then
  echo "Landed is healthy and Caddy answers, but with a certificate that is not trusted: Caddy made it itself because no public authority issues one for this DOMAIN (an IP address, localhost, or a name ending in .local or .internal). Set DOMAIN in .env.vm to a real host name, or <ip>.sslip.io (203.0.113.7.sslip.io for 203.0.113.7), and deploy again."
elif curl -fsSk --connect-timeout 5 --max-time 8 --resolve "${DOMAIN}:443:127.0.0.1" "$url" >/dev/null 2>&1; then
  echo "Landed is healthy and Caddy answers on this machine, so the problem is outside it: DOMAIN's DNS must point at this VM, and ports 80 and 443 must be open in the cloud firewall."
else
  echo "Landed is healthy but Caddy does not answer: it probably has no certificate yet. Read Caddy's log below (DNS, and ports 80 and 443 open from the internet)."
fi
$COMPOSE ps
echo "--- landed, last 60 lines"
$COMPOSE logs --no-color --tail 60 landed
echo "--- caddy, last 25 lines"
$COMPOSE logs --no-color --tail 25 caddy
exit 1
