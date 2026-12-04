#!/bin/sh
# Filum's proxy, before nginx starts: from FILUM_AUTH_USER and
# FILUM_AUTH_PASSWORD it writes the two lines that ask for them
# (/etc/nginx/filum/auth.conf, which deploy/nginx.conf includes), and leaves
# them out when neither is set.
#
# The image has no htpasswd, so the password is hashed the one way nginx reads
# without a program of its own: {SHA} and the password's SHA-1 in base64.
set -eu

user=${FILUM_AUTH_USER:-}
password=${FILUM_AUTH_PASSWORD:-}

# half of one stops the proxy rather than leaving it open by accident
if [ -n "$user" ] && [ -z "$password" ] || [ -z "$user" ] && [ -n "$password" ]; then
  echo "Filum: set both FILUM_AUTH_USER and FILUM_AUTH_PASSWORD, or neither" >&2
  exit 1
fi

mkdir -p /etc/nginx/filum

if [ -n "$user" ]; then
  digest=$(printf '%s' "$password" | sha1sum | cut -d ' ' -f 1 | xxd -r -p | base64 | tr -d '\n')
  printf '%s:{SHA}%s\n' "$user" "$digest" > /etc/nginx/filum/passwords
  chmod 600 /etc/nginx/filum/passwords
  cat > /etc/nginx/filum/auth.conf <<'LINES'
auth_basic "Filum";
auth_basic_user_file /etc/nginx/filum/passwords;
LINES
  echo "Filum's proxy asks for the name and password in FILUM_AUTH_USER ($user)"
else
  : > /etc/nginx/filum/auth.conf
  echo "Filum's proxy is open: FILUM_AUTH_USER and FILUM_AUTH_PASSWORD are not set"
fi

exec /docker-entrypoint.sh nginx -g 'daemon off;'
