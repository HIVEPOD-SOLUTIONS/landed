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

# A setting on two lines: Docker uses the LAST one, so an earlier line (an old key, say) is text that looks as if it counts.
# Only the name and the line numbers are shown, never a value.
for k in $(sed -n 's/^[[:space:]]*\([A-Za-z_][A-Za-z0-9_]*\)=.*/\1/p' "$file" | sort | uniq -d); do
  warn "$k is set on lines $(grep -nE "^[[:space:]]*$k=" "$file" | cut -d: -f1 | tr '\n' ' ' | sed 's/ $//'): the container uses the last one"
done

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

# --- Recovery by ID check. Off unless ID_DESK_RECOVERY=on. It lets whoever passes the ID provider's check as an account's owner start a recovery
# --- of an account that opted in, so it needs a real provider (never the simulated desk), and a sandbox provider only checks made-up data.
rec="$(value ID_DESK_RECOVERY | lower)"
if has ID_DESK_RECOVERY; then
  case "$rec" in
    on | off | '') ;; # empty is read as off, as Landed reads it
    *) fail "ID_DESK_RECOVERY must be on or off" ;;
  esac
fi
if [ "$rec" = on ]; then
  if [ "$desk" != dojah ]; then
    fail "ID_DESK_RECOVERY=on needs ID_DESK=dojah: with the simulated desk anyone could type an ID number and take over an account that opted in"
  else
    case "$(value DOJAH_ENV | lower)" in
      production) warn "ID_DESK_RECOVERY=on with DOJAH_ENV=production: whoever passes Dojah's check as an account's owner can start a recovery of it. That trusts the ID desk" ;;
      *) warn "ID_DESK_RECOVERY=on with a Dojah sandbox (or a fake) checks made-up data, so it protects nothing: for testing only" ;;
    esac
  fi
fi

# --- The Ask assistant. Left out, the Ask page checks a question with built-in rules only and sends nothing anywhere. ASK_ASSISTANT=claude
# --- or qwen also sends the place and question a person types to Anthropic or to Alibaba Cloud, bills every use to the key in this file,
# --- and needs that key: the other secret this file may hold. Values are never printed.
assist="$(value ASK_ASSISTANT | lower)"
if has ASK_ASSISTANT; then
  case "$assist" in
    rules | off | claude | qwen | '') ;; # empty is read as rules, as Landed reads it
    *) fail "ASK_ASSISTANT must be rules, claude or qwen" ;;
  esac
fi

# An http:// address names this computer (the only place Landed allows http for Qwen) when its host is 127.0.0.1, localhost or [::1].
this_computer() {
  rest="${1#http://}"
  hostport="${rest%%/*}"
  case "$hostport" in
    127.0.0.1 | 127.0.0.1:* | localhost | localhost:* | '[::1]' | '[::1]':*) return 0 ;;
  esac
  return 1
}

if [ "$assist" = claude ]; then
  v="$(value ANTHROPIC_API_KEY)"
  if [ -z "$v" ]; then
    fail "ASK_ASSISTANT=claude needs ANTHROPIC_API_KEY (a key from the Anthropic Console)"
  else
    case "$v" in
      *[[:space:]\"\'\\]*) fail "ANTHROPIC_API_KEY has a space, a quote or a backslash: write the key exactly as the Anthropic Console shows it, without quotes" ;;
    esac
    warn "ANTHROPIC_API_KEY is in this file: keep the file readable by you only (chmod 600 $file) and never commit it. Every use of the assistant is billed to this key, and the place and question people type are sent to Anthropic"
  fi
  case "$(value ASSIST_MODEL)" in
    '') ;;
    claude-) fail "ASSIST_MODEL must be a Claude model id such as claude-opus-5-5" ;;
    claude-*[!a-z0-9.-]*) fail "ASSIST_MODEL must be a Claude model id such as claude-opus-5-5" ;;
    claude-*) ;;
    *) fail "ASSIST_MODEL must be a Claude model id such as claude-opus-5-5" ;;
  esac
  case "$(value ASSIST_BASE_URL)" in
    '') ;;
    http://?* | https://?*) warn "ASSIST_BASE_URL is set, which points the assistant at a fake Anthropic for tests: on a server it should not be set" ;;
    *) fail "ASSIST_BASE_URL must start with http:// or https:// (it is only for a fake Anthropic in tests)" ;;
  esac
  for k in QWEN_API_KEY DASHSCOPE_API_KEY QWEN_BASE_URL ASSIST_FAKE; do
    if has "$k" && [ -n "$(value "$k")" ]; then warn "$k is set but ASK_ASSISTANT is claude, so Landed ignores it"; fi
  done
elif [ "$assist" = qwen ]; then
  # QWEN_API_KEY, or DASHSCOPE_API_KEY (the name Alibaba's documentation uses) when that one is empty, as Landed reads them.
  kname=QWEN_API_KEY
  v="$(value QWEN_API_KEY)"
  if [ -z "$v" ]; then
    kname=DASHSCOPE_API_KEY
    v="$(value DASHSCOPE_API_KEY)"
  fi
  if [ -z "$v" ]; then
    fail "ASK_ASSISTANT=qwen needs QWEN_API_KEY (a key from QwenCloud or Alibaba Cloud Model Studio; DASHSCOPE_API_KEY works too)"
  else
    case "$v" in
      *[[:space:]\"\'\\]*) fail "$kname has a space, a quote or a backslash: write the key exactly as Model Studio shows it, without quotes" ;;
    esac
    warn "$kname is in this file: keep the file readable by you only (chmod 600 $file) and never commit it. Every use of the assistant is billed to this key, and the place and question people type are sent to Alibaba Cloud"
  fi
  m="$(value ASSIST_MODEL)"
  case "$m" in
    '') ;;
    [!A-Za-z0-9]* | *[!A-Za-z0-9._:/-]*) fail "ASSIST_MODEL must be a model id such as qwen-plus (letters, digits and . - _ : /)" ;;
    *) [ "$(printf '%s' "$m" | wc -c)" -le 80 ] || fail "ASSIST_MODEL is longer than 80 characters" ;;
  esac
  u="$(value QWEN_BASE_URL)"
  case "$u" in
    '') ;;
    https://?*)
      rest="${u#https://}"
      case "${rest%%/*}" in *@*) fail "QWEN_BASE_URL must not hold a user name or password: the key goes in QWEN_API_KEY" ;; esac
      case "$u" in *\?* | *#*) fail "QWEN_BASE_URL must not have a ? or # part" ;; esac
      ;;
    http://?*)
      if this_computer "$u"; then
        warn "QWEN_BASE_URL points at a server on this machine, which is for tests: on a server it should not be set"
      else
        fail "QWEN_BASE_URL must start with https:// (http:// is allowed only for a server on this computer): the key and the question travel to it"
      fi
      ;;
    *) fail "QWEN_BASE_URL must start with https:// (http:// is allowed only for a server on this computer): the key and the question travel to it" ;;
  esac
  # A QwenCloud key (sk-ws-..., the prefix is not secret) is refused anywhere but QwenCloud's own address for the region it was made in.
  case "$v" in
    sk-ws-*)
      uh="${u#https://}"
      uh="${uh%%/*}"
      uh="${uh%%:*}"
      case "$uh" in
        qwencloudapi.com | *.qwencloudapi.com) ;;
        *) warn "$kname looks like a QwenCloud key (sk-ws-...), which works only at QwenCloud's address for the region it was made in: set QWEN_BASE_URL=https://ap-southeast-1.maas.qwencloudapi.com/compatible-mode/v1 for Singapore" ;;
      esac
      ;;
  esac
  case "$(value ASSIST_FAKE | lower)" in
    1 | on | true | yes) warn "ASSIST_FAKE is set, so the page will say the assistant is a test on this computer, not an AI: on a server it should not be set" ;;
  esac
  for k in ANTHROPIC_API_KEY ASSIST_BASE_URL; do
    if has "$k" && [ -n "$(value "$k")" ]; then warn "$k is set but ASK_ASSISTANT is qwen, so Landed ignores it"; fi
  done
else
  for k in ANTHROPIC_API_KEY ASSIST_MODEL ASSIST_BASE_URL QWEN_API_KEY DASHSCOPE_API_KEY QWEN_BASE_URL ASSIST_FAKE; do
    if has "$k" && [ -n "$(value "$k")" ]; then warn "$k is set but ASK_ASSISTANT is not claude or qwen, so Landed ignores it"; fi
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
    ASK_ASSISTANT | ANTHROPIC_API_KEY | ASSIST_MODEL | ASSIST_BASE_URL | ASSIST_FAKE | QWEN_API_KEY | DASHSCOPE_API_KEY | QWEN_BASE_URL | ID_DESK_RECOVERY) ;;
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
