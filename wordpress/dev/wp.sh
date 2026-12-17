#!/usr/bin/env bash
# Local WordPress for connector tests.
#   wp.sh up      start it, installing WordPress on first run (http://localhost:8091, admin / admin)
#   wp.sh reset   delete its database and files, then start it fresh
#   wp.sh down    stop it, keeping its data
#   wp.sh cli ... run a wp-cli command (wp.sh cli plugin list)
set -euo pipefail
cd "$(dirname "$0")"

port="${JAGAWP_WP_PORT:-8091}"
url="http://localhost:${port}"
compose() { docker compose -f compose.yaml "$@"; }
cli() { compose run --rm -T cli wp "$@"; }

up() {
  compose up -d --wait db wordpress
  # The image copies WordPress into the volume on its first request-free start; wait for wp-config.php.
  for _ in $(seq 1 60); do compose exec -T wordpress test -f /var/www/html/wp-config.php && break; sleep 1; done
  if ! cli core is-installed >/dev/null 2>&1; then
    cli core install --url="$url" --title='Jagawp Lokal' --admin_user=admin --admin_password=admin \
      --admin_email=admin@example.test --skip-email
    cli rewrite structure '/%postname%/'
  fi
  echo "WordPress: ${url}/wp-admin (admin / admin)"
}

case "${1:-up}" in
  up) up ;;
  reset) compose down -v; up ;;
  down) compose down ;;
  cli) shift; cli "$@" ;;
  *) echo "Usage: wp.sh up|reset|down|cli ..." >&2; exit 1 ;;
esac
