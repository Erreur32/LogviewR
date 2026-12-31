#!/bin/sh
# LogviewR agent: one binary and a systemd service that send the logs of this machine to LogviewR.
# Nothing listens here. LogviewR can only ask for an update: when, never what.
#
#   install-agent.sh --version X.Y.Z --server https://192.0.2.1:7501 --certificate MIIB...
#                      first install, or new access: asks for the code made in LogviewR
#                      (Administration > Machines)
#   install-agent.sh --version X.Y.Z --upgrade      new binary, settings and secret kept
#   install-agent.sh --auto-update                  latest signed release, if it is newer: run by systemd
#                      every night, and when an administrator asks for it in LogviewR
#   --no-auto-update   nothing at night, only when asked in LogviewR. Kept by the next updates
#   install-agent.sh --uninstall                    service and binary removed, settings set aside
#   --log plugin:type:/path   a log to send (repeat it); plugin: host-system, nginx, apache or npm.
#   --folder plugin:/path     every log of a folder, those created later too (repeat it). In a web
#                      folder: access and error logs only
#                      Without --log nor --folder, the usual web folders found here are sent
#   The usual system logs (syslog, auth.log...) are always sent: "systemLogs": false in the settings
#   of the agent stops them
#   --from <folder>    takes the files of the release from this folder instead of downloading them
#
# The binary is checked against SHA256SUMS, itself signed with the key below. The private key never
# leaves the author's machine: neither GitHub nor LogviewR holds it.
set -eu

RELEASE_KEY="-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAoM/9jh/BjNfmofjxxeQmSgRHLQHExxRPAsU5J9jpoH4=
-----END PUBLIC KEY-----"

REPO="https://github.com/Erreur32/LogviewR"
NAME="logviewr-agent"
BIN="/usr/local/bin/$NAME"
ETC="/etc/$NAME"
CONFIG="$ETC/agent.json"
STATE="/var/lib/$NAME"
UNIT="/etc/systemd/system/$NAME.service"
# Updates: this script, kept here and run by root. The agent itself has no right to install anything
UPDATER="/usr/local/lib/$NAME/install-agent.sh"
UPDATE_UNIT="/etc/systemd/system/$NAME-update"
UPDATE_ASKED="$STATE/update-asked"

VERSION="" SERVER="" CERTIFICATE="" FROM="" LOGS="" FOLDERS="" ACTION="install" AT_NIGHT="yes"

fail() {
  echo "Error: $*" >&2
  exit 1
}

while [ $# -gt 0 ]; do
  case "$1" in
    --version | --server | --certificate | --from | --log | --folder)
      [ $# -ge 2 ] || fail "$1 needs a value"
      # grep reads line by line: a value with a line break would pass on its first line only
      [ "$(printf '%s' "$2" | wc -l)" -eq 0 ] || fail "$1 holds a line break"
      case "$1" in
        --version) VERSION=$2 ;;
        --server) SERVER=${2%/} ;;
        --certificate) CERTIFICATE=$2 ;;
        --from) FROM=$2 ;;
        --log) LOGS="$LOGS $2" ;;
        --folder) FOLDERS="$FOLDERS $2" ;;
      esac
      shift 2 ;;
    --upgrade) ACTION="upgrade"; shift ;;
    --auto-update) ACTION="auto-update"; shift ;;
    --no-auto-update) AT_NIGHT="no"; shift ;;
    --uninstall) ACTION="uninstall"; shift ;;
    *) fail "unknown option $1" ;;
  esac
done

[ "$(id -u)" -eq 0 ] || fail "run this as root"
[ -d /run/systemd/system ] || fail "systemd is not running here"

stamp() { date +%Y%m%d_%H%M%S; }
matches() { printf '%s\n' "$1" | grep -Eq "$2"; }

if [ "$ACTION" = "uninstall" ]; then
  # One by one: an agent installed before the updates has the first one only
  for unit in "$NAME.service" "$NAME-update.timer" "$NAME-update.path"; do
    systemctl disable --now "$unit" >/dev/null 2>&1 || true
  done
  rm -f "$UNIT" "$UPDATE_UNIT.service" "$UPDATE_UNIT.timer" "$UPDATE_UNIT.path" "$BIN" "$BIN.bak" "$UPDATER"
  rmdir "${UPDATER%/*}" 2>/dev/null || true
  systemctl daemon-reload
  aside=$(stamp)
  for dir in "$ETC" "$STATE"; do
    if [ -d "$dir" ]; then mv "$dir" "$dir.removed.$aside"; fi
  done
  echo "Agent removed. Its settings and secret are set aside with the suffix .removed.$aside"
  echo "In LogviewR, refuse this machine (Administration > Machines): its secret stops working."
  exit 0
fi

if [ "$ACTION" = "auto-update" ]; then
  rm -f "$UPDATE_ASKED" # first: systemd starts this again as long as it is there
  latest=$(curl -fsS --proto '=https' --tlsv1.2 -o /dev/null -w '%{redirect_url}' "$REPO/releases/latest") || fail "the latest version could not be read"
  VERSION=${latest##*/v}
  matches "$VERSION" '^[0-9]+\.[0-9]+\.[0-9]+$' || fail "the latest version could not be read"
  if [ "$("$BIN" --version 2>/dev/null)" = "$VERSION" ]; then
    echo "Up to date: $VERSION"
    exit 0
  fi
fi

matches "$VERSION" '^[0-9]+\.[0-9]+\.[0-9]+$' || fail "--version X.Y.Z is required"
if [ "$ACTION" != "install" ]; then
  if [ ! -f "$CONFIG" ] || [ ! -f "$UNIT" ]; then fail "no agent installed here: nothing to upgrade"; fi
else
  matches "$SERVER" '^https://([A-Za-z0-9.-]+|\[[0-9A-Fa-f:]+\]):[0-9]{1,5}$' || fail "--server https://address:port is required"
  # No {100,4000} here: such a pattern is very slow to prepare for grep
  matches "$CERTIFICATE" '^[A-Za-z0-9+/]+={0,2}$' || fail "--certificate (base64) is required"
fi
for log in $LOGS; do
  matches "$log" '^(host-system|nginx|apache|npm):[a-z0-9_-]{1,32}:(/[A-Za-z0-9_.@+-]+)+$' || fail "--log $log: plugin:type:/path expected"
done
for folder in $FOLDERS; do
  matches "$folder" '^(host-system|nginx|apache|npm):(/[A-Za-z0-9_.@+-]+)+$' || fail "--folder $folder: plugin:/path expected"
done

case "$(uname -m)" in
  x86_64) ARCH="amd64" ;;
  aarch64) ARCH="arm64" ;;
  *) fail "no agent for $(uname -m)" ;;
esac
command -v setpriv >/dev/null 2>&1 || fail "setpriv is needed (package util-linux)"
case "$(openssl version 2>/dev/null)" in
  "OpenSSL 3"* | "OpenSSL 4"*) ;;
  *) fail "OpenSSL 3 or later is needed to check the signature" ;;
esac

# An older version, even signed, could bring an old flaw back
if [ -x "$BIN" ]; then
  installed=$("$BIN" --version 2>/dev/null) || installed="0.0.0"
  newest=$(printf '%s\n%s\n' "$installed" "$VERSION" | sort -V | tail -n 1)
  [ "$newest" = "$VERSION" ] || fail "version $installed is installed: $VERSION is older"
fi

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
trap 'exit 1' INT TERM
file="$NAME-linux-$ARCH"
for item in "$file" install-agent.sh SHA256SUMS SHA256SUMS.sig; do
  if [ -n "$FROM" ]; then
    cp "$FROM/$item" "$tmp/$item" || fail "$item not found in $FROM"
  else
    echo "Downloading $item"
    curl -fsSL --proto '=https' --tlsv1.2 -o "$tmp/$item" "$REPO/releases/download/v$VERSION/$item" || fail "download failed: $item"
  fi
done
printf '%s\n' "$RELEASE_KEY" >"$tmp/key.pem"
openssl pkeyutl -verify -rawin -pubin -inkey "$tmp/key.pem" -in "$tmp/SHA256SUMS" -sigfile "$tmp/SHA256SUMS.sig" >/dev/null 2>&1 ||
  fail "wrong signature: these files do not come from the author of LogviewR"
for item in "$file" install-agent.sh; do
  (cd "$tmp" && grep " $item\$" SHA256SUMS | sha256sum -c - >/dev/null 2>&1) || fail "$item was altered"
done
chmod 755 "$tmp/$file"
got=$("$tmp/$file" --version 2>/dev/null) || fail "the agent does not run on this machine"
[ "$got" = "$VERSION" ] || fail "this is version $got, $VERSION expected"

if [ "$ACTION" = "auto-update" ]; then
  # The script of the new version knows what this version needs
  sh "$tmp/install-agent.sh" --version "$VERSION" --upgrade --from "$tmp"
  exit
fi

if ! id "$NAME" >/dev/null 2>&1; then
  useradd --system --no-create-home --home-dir "$STATE" --shell /usr/sbin/nologin "$NAME"
fi
for group in adm systemd-journal; do
  if getent group "$group" >/dev/null; then usermod -aG "$group" "$NAME"; fi
done
as_agent() { setpriv --reuid="$NAME" --regid="$NAME" --init-groups --no-new-privs "$@"; }

# Prints the folders to send, plugin:path
usual_folders() {
  for folder in nginx:/var/log/nginx apache:/var/log/apache2 apache:/var/log/httpd; do
    if [ -d "${folder##*:}" ] && [ ! -L "${folder##*:}" ]; then echo "$folder"; fi
  done
}

write_config() {
  if [ -z "$LOGS$FOLDERS" ]; then
    FOLDERS=$(usual_folders)
  fi
  journald=false
  if [ -x /usr/bin/journalctl ]; then journald=true; fi
  {
    printf '{\n  "server": "%s",\n  "certificate": "%s",\n  "journald": %s,\n  "logs": [' "$SERVER" "$CERTIFICATE" "$journald"
    separator=""
    for log in $LOGS; do
      rest=${log#*:}
      printf '%s\n    { "plugin": "%s", "type": "%s", "path": "%s" }' "$separator" "${log%%:*}" "${rest%%:*}" "${rest#*:}"
      separator=","
    done
    printf '\n  ],\n  "folders": ['
    separator=""
    for folder in $FOLDERS; do
      printf '%s\n    { "plugin": "%s", "path": "%s" }' "$separator" "${folder%%:*}" "${folder#*:}"
      separator=","
    done
    printf '\n  ]\n}\n'
  } >"$tmp/agent.json"
  install -d -m 755 "$ETC"
  if [ -f "$CONFIG" ]; then cp -p "$CONFIG" "$CONFIG.bak.$(stamp)"; fi
  install -m 644 "$tmp/agent.json" "$CONFIG"
}

if [ "$ACTION" = "install" ]; then
  write_config
  install -d -m 700 -o "$NAME" -g "$NAME" "$STATE"
  # Typed, never an argument: those are visible to every user of the machine
  printf 'Code made in LogviewR: ' >/dev/tty
  stty -echo </dev/tty
  trap 'stty echo </dev/tty; exit 1' INT TERM
  IFS= read -r code </dev/tty || true
  stty echo </dev/tty
  trap 'exit 1' INT TERM
  echo >/dev/tty
  chmod 711 "$tmp"
  printf '%s' "$code" | as_agent env STATE_DIRECTORY="$STATE" "$tmp/$file" enroll || fail "not enrolled"
fi

# The paths hold no space, see --log
# shellcheck disable=SC2013
for path in $(sed -n 's/.*"path": *"\([^"]*\)".*/\1/p' "$CONFIG"); do
  as_agent test -r "$path" || echo "Warning: the agent cannot read $path (no right is added for it)" >&2
done

if [ -f "$BIN" ]; then cp -p "$BIN" "$BIN.bak"; fi
install -m 755 "$tmp/$file" "$BIN.new"
mv "$BIN.new" "$BIN"

# With an IP address, the service can reach LogviewR and nothing else
address=$(sed -n 's#.*"server": *"https://\[\{0,1\}\([^]"]*\)\]\{0,1\}:[0-9]*".*#\1#p' "$CONFIG")
NETWORK=""
if matches "$address" '^[0-9.]+$|:'; then
  NETWORK="IPAddressDeny=any
IPAddressAllow=$address"
  # LogviewR on this same machine: Docker rewrites the address to the one of the container, which
  # may change, before the filter sees it. Private networks then, still not the Internet
  case "$(ip route get "$address" 2>/dev/null)" in
    "local "*) NETWORK="$NETWORK 10.0.0.0/8 172.16.0.0/12 192.168.0.0/16 fc00::/7" ;;
    *) ;; # another machine: its address only
  esac
else
  echo "Note: LogviewR is given by its name, the network of the service is not limited to it" >&2
fi

cat >"$UNIT" <<EOF
[Unit]
Description=LogviewR agent (sends the logs of this machine)
Documentation=$REPO
After=network-online.target
Wants=network-online.target

[Service]
ExecStart=$BIN
User=$NAME
Group=$NAME
Restart=always
RestartSec=10
StateDirectory=$NAME
StateDirectoryMode=0700
UMask=0077
Nice=10
CPUQuota=20%
MemoryMax=300M
$NETWORK
NoNewPrivileges=yes
CapabilityBoundingSet=
ProtectSystem=strict
ProtectHome=read-only
PrivateTmp=yes
PrivateDevices=yes
ProtectProc=invisible
ProtectClock=yes
ProtectHostname=yes
ProtectControlGroups=yes
ProtectKernelLogs=yes
ProtectKernelModules=yes
ProtectKernelTunables=yes
RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6
RestrictNamespaces=yes
RestrictRealtime=yes
RestrictSUIDSGID=yes
LockPersonality=yes
SystemCallArchitectures=native
SystemCallFilter=@system-service
SystemCallErrorNumber=EPERM

[Install]
WantedBy=multi-user.target
EOF

install -d -m 755 "${UPDATER%/*}"
install -m 755 "$tmp/install-agent.sh" "$UPDATER.new"
mv "$UPDATER.new" "$UPDATER"
# Turned off earlier: an update does not turn it on again
if [ "$ACTION" = "upgrade" ] && [ -f "$UPDATE_UNIT.timer" ] && ! systemctl is-enabled --quiet "$NAME-update.timer"; then
  AT_NIGHT="no"
fi

cat >"$UPDATE_UNIT.service" <<EOF
[Unit]
Description=Update of the LogviewR agent (signed releases only)
Documentation=$REPO
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
ExecStart=/bin/sh $UPDATER --auto-update
TimeoutStartSec=15min
PrivateTmp=yes
EOF

cat >"$UPDATE_UNIT.timer" <<EOF
[Unit]
Description=Update of the LogviewR agent, at night

[Timer]
OnCalendar=*-*-* 02:30
RandomizedDelaySec=3h
Persistent=yes

[Install]
WantedBy=timers.target
EOF

cat >"$UPDATE_UNIT.path" <<EOF
[Unit]
Description=Update of the LogviewR agent, when asked in LogviewR

[Path]
PathExists=$UPDATE_ASKED

[Install]
WantedBy=multi-user.target
EOF

# No secret in them. With a strict umask they would be 600, and systemd warns about it at each reload
chmod 644 "$UNIT" "$UPDATE_UNIT.service" "$UPDATE_UNIT.timer" "$UPDATE_UNIT.path"
systemctl daemon-reload
systemctl enable "$NAME.service" >/dev/null 2>&1
systemctl enable --now "$NAME-update.path" >/dev/null 2>&1
if [ "$AT_NIGHT" = "yes" ]; then
  systemctl enable --now "$NAME-update.timer" >/dev/null 2>&1
else
  systemctl disable --now "$NAME-update.timer" >/dev/null 2>&1 || true
fi
systemctl restart "$NAME.service"
sleep 3
if ! systemctl is-active --quiet "$NAME.service"; then
  journalctl -u "$NAME.service" -n 15 --no-pager >&2 || true
  if [ "$ACTION" = "upgrade" ] && [ -f "$BIN.bak" ]; then
    # Nobody is there at night: the logs go on with the previous version
    cp -p "$BIN.bak" "$BIN.new"
    mv "$BIN.new" "$BIN"
    systemctl restart "$NAME.service"
    fail "version $VERSION did not stay up: the previous one is back"
  fi
  fail "the agent is installed but did not stay up"
fi
echo "LogviewR agent $VERSION is running."
echo "  Settings: $CONFIG (then: systemctl restart $NAME)"
echo "  Messages: journalctl -u $NAME -f"
if [ "$AT_NIGHT" = "yes" ]; then
  echo "  Updates: at night, by itself (--no-auto-update stops that)"
else
  echo "  Updates: only when asked in LogviewR (Administration > Machines)"
fi
