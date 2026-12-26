#!/bin/sh
set -eu
cd "$(dirname "$0")"
umask 077
set -C
db=$(openssl rand -hex 32)
root=$(openssl rand -hex 32)
admin=$(openssl rand -hex 24)
printf 'QS_HTTP_PORT=5077\nQS_DB_PASSWORD=%s\nQS_ROOT_PASSWORD=%s\nQS_ADMIN_PASSWORD=%s\n' "$db" "$root" "$admin" > .env
