#!/bin/sh
# Checks a Landed .env.vm before a deploy: the mistakes that make Caddy or the container crash-loop, and
# the one that must never happen here (a key in the file).
#
#   sh deploy/check-env.sh [file]        the file defaults to .env.vm in the current folder
#
# One line per finding: FAIL (fix it), WARN (look at it) or OK. It never prints a value from the file.
# Exit status: 0 nothing to fix (warnings are allowed), 1 something to fix, 2 the file cannot be read.
# The deploy workflow runs it on the VM before it touches anything; run it yourself after editing the file.
# Written for plain sh, because the VM may have nothing else.

export LC_ALL=C
file="${1:-.env.vm}"

if [ ! -r "$file" ]; then
  echo "FAIL  $file cannot be read (copy deploy/vm.env.example there and fill it in)"
  exit 2
fi

bad=0
fail() { echo "FAIL  $1"; bad=1; }
warn() { echo "WARN  $1"; }

has() { grep -Eq "^[[:space:]]*$1=" "$file"; }
# The value of KEY from the last line that sets it, which is what the container would see.
value() { grep -E "^[[:space:]]*$1=" "$file" | tail -n 1 | sed 's/^[^=]*=//'; }

# Windows line endings put a carriage return on the end of every value, and Caddy then refuses the host name.
if grep -q "$(printf '\r')" "$file"; then
  fail "the file has Windows line endings: run  sed -i 's/\\r\$//' $file"
fi

# Anything that is not blank, a comment or KEY=VALUE.
odd="$(grep -nEv '^[[:space:]]*(#.*)?$|^[[:space:]]*[A-Za-z_][A-Za-z0-9_]*=' "$file" | cut -d: -f1 | tr '\n' ' ' | sed 's/ $//')"
[ -z "$odd" ] || fail "line(s) $odd are not KEY=VALUE"

# --- DOMAIN: Caddy serves this host name and gets its certificate for it.
domain="$(value DOMAIN)"
if [ -z "$domain" ]; then
  fail "DOMAIN is missing or empty, and Caddy cannot start without it: use a domain that points at this VM, or <vm-ip>.sslip.io"
else
  case "$domain" in
    *://*) fail "DOMAIN has a scheme: write only the host name, for example landed.example.com" ;;
    */*) fail "DOMAIN has a slash: write only the host name" ;;
    *:*) fail "DOMAIN has a port: write only the host name (Caddy uses 80 and 443)" ;;
    *[!A-Za-z0-9.-]*) fail "DOMAIN has a character a host name cannot have (a space, a quote or a symbol)" ;;
    .* | *. | *..* | -*) fail "DOMAIN is not a valid host name" ;;
    localhost | *.localhost) warn "DOMAIN is localhost: Caddy will use a certificate your browser does not trust, and nobody else can reach it" ;;
    *[!0-9.]*) ;;
    *) fail "DOMAIN is an IP address: no public certificate is issued for one (Caddy makes its own, which browsers refuse) and passkeys do not work on one. Use a host name that points at this VM (landed.example.com), or <ip>.sslip.io if you have no domain (203.0.113.7.sslip.io)" ;;
  esac
fi

# --- Whole numbers.
for k in CHECKER_TRAVEL_S EXAMINER_EVERY_S CHECKER_DEPOSIT UPGRADE_DELAY_S; do
  if has "$k"; then
    case "$(value "$k")" in
      '' | *[!0-9]*) fail "$k must be a whole number (an empty value is not 'unset': Landed would read it as 0)" ;;
    esac
  fi
done

# --- RECOVERY_DELAY_S: how long a started account recovery waits, in seconds. Empty is read as unset, as Landed reads it.
if has RECOVERY_DELAY_S; then
  r="$(value RECOVERY_DELAY_S)"
  case "$r" in
    '') ;;
    *[!0-9]*) fail "RECOVERY_DELAY_S must be a whole number of seconds from 60 to 2592000" ;;
    *) { [ "$r" -ge 60 ] && [ "$r" -le 2592000 ]; } 2>/dev/null || fail "RECOVERY_DELAY_S must be a whole number of seconds from 60 to 2592000" ;;
  esac
fi

# --- PUBLIC_URL: where the outside world reaches this server, if the forwarded headers are not enough.
if has PUBLIC_URL; then
  case "$(value PUBLIC_URL)" in
    https://*/*) fail "PUBLIC_URL must look like https://landed.example.com: no path and no trailing slash" ;;
    https://?*) ;;
    *) fail "PUBLIC_URL must start with https://" ;;
  esac
fi

# --- Push notifications.
if has PUSH_SUBJECT; then
  case "$(value PUSH_SUBJECT)" in
    mailto:?*@?* | https://?*) ;;
    *) fail "PUSH_SUBJECT must be mailto:you@example.com or an https:// address" ;;
  esac
fi
if has PUSH_EXTRA_HOSTS; then
  case "$(value PUSH_EXTRA_HOSTS)" in
    '' | *[!A-Za-z0-9.,-]*) fail "PUSH_EXTRA_HOSTS is a comma-separated list of host names, with nothing else in it" ;;
  esac
fi

# --- The ID desk. The simulated desk (the default) needs none of this. Dojah needs an app id and a secret key; the key is
# --- the one secret this file may hold, and it must be a SANDBOX key. Values are never printed.
lower() { tr 'A-Z' 'a-z' | tr -d ' \t'; }
desk="$(value ID_DESK | lower)"
if has ID_DESK; then
  case "$desk" in
    simulated | dojah | '') ;; # empty is read as simulated, as Landed reads it
    *) fail "ID_DESK must be simulated or dojah" ;;
  esac
fi
if [ "$desk" = dojah ]; then
  for k in DOJAH_APP_ID DOJAH_SECRET_KEY; do
    v="$(value "$k")"
    if [ -z "$v" ]; then
      fail "ID_DESK=dojah needs $k (from the app's page on the Dojah dashboard)"
    else
      case "$v" in
        *[[:space:]\"\'\\]*) fail "$k has a space, a quote or a backslash: write the value exactly as the Dojah dashboard shows it, without quotes" ;;
      esac
    fi
  done
  if has DOJAH_ENV; then
    case "$(value DOJAH_ENV | lower)" in
      sandbox) ;;
      production) warn "DOJAH_ENV=production: real people's ID numbers and selfies would be sent to Dojah. That needs their consent, a paid Dojah account and data-protection handling, and this build is a testnet demo" ;;
      *) fail "DOJAH_ENV must be sandbox or production" ;;
    esac
  fi
  if has DOJAH_THRESHOLD; then
    t="$(value DOJAH_THRESHOLD)"
    case "$t" in
      '' | *[!0-9]*) fail "DOJAH_THRESHOLD must be a whole number from 50 to 100" ;;
      *) { [ "$t" -ge 50 ] && [ "$t" -le 100 ]; } 2>/dev/null || fail "DOJAH_THRESHOLD must be a whole number from 50 to 100" ;;
    esac
  fi
  case "$(value DOJAH_BASE_URL)" in
    '') ;;
    http://?* | https://?*) warn "DOJAH_BASE_URL is set, which points the ID desk at a fake Dojah for tests: on a server it should not be set" ;;
    *) fail "DOJAH_BASE_URL must start with http:// or https:// (it is only for a fake Dojah in tests)" ;;
  esac
  [ -z "$(value DOJAH_SECRET_KEY)" ] || warn "DOJAH_SECRET_KEY is in this file: keep the file readable by you only (chmod 600 $file), never commit it, and use a sandbox key. The simulated desk needs no key"
else
  for k in DOJAH_APP_ID DOJAH_SECRET_KEY DOJAH_ENV DOJAH_THRESHOLD DOJAH_BASE_URL; do
    if has "$k" && [ -n "$(value "$k")" ]; then warn "$k is set but ID_DESK is not dojah, so Landed ignores it"; fi
  done
fi

# --- Set by the image. Changing them moves the state out of its volume, or away from where Caddy looks.
for k in LANDED_STATE_DIR LANDED_WASM API_HOST API_PORT API_URL API_DB EXAMINER_PORT EXAMINER_URL EXAMINER_DB CHECKER_PORT CHECKER_ID CHECKER_DB KEEPER KEEPER_START_LEDGER DEMO_MODE NODE_ENV; do
  has "$k" && fail "$k is set by the image and must not be set here: remove it"
done

# --- Anything else Landed does not read.
sed -n 's/^[[:space:]]*\([A-Za-z_][A-Za-z0-9_]*\)=.*/\1/p' "$file" | sort -u | while read -r k; do
  case "$k" in
    DOMAIN | PUBLIC_URL | PUSH_SUBJECT | PUSH_EXTRA_HOSTS | CHECKER_TRAVEL_S | EXAMINER_EVERY_S | CHECKER_DEPOSIT | UPGRADE_DELAY_S) ;;
    ID_DESK | DOJAH_APP_ID | DOJAH_SECRET_KEY | DOJAH_ENV | DOJAH_THRESHOLD | DOJAH_BASE_URL | RECOVERY_DELAY_S) ;;
    LANDED_STATE_DIR | LANDED_WASM | API_HOST | API_PORT | API_URL | API_DB | EXAMINER_PORT | EXAMINER_URL | EXAMINER_DB) ;;
    CHECKER_PORT | CHECKER_ID | CHECKER_DB | KEEPER | KEEPER_START_LEDGER | DEMO_MODE | NODE_ENV) ;;
    *) warn "$k is not a setting Landed reads" ;;
  esac
done

# --- A Stellar key. Landed makes its own throwaway testnet keys in the state volume and needs none from here.
keyline="$(grep -nE '(^|[^A-Z2-7])S[A-Z2-7]{55}([^A-Z2-7]|$)' "$file" | cut -d: -f1 | tr '\n' ' ' | sed 's/ $//')"
[ -z "$keyline" ] || fail "line(s) $keyline look like a Stellar secret key. Never put a key in this file, and above all never a mainnet one"

[ "$bad" -eq 0 ] && echo "OK    $file looks right"
exit "$bad"
