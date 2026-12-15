#!/usr/bin/env bash
# Fills .env with random secrets and a fresh RS256 key pair. Never commit .env.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .env ] || cp .env.example .env

rand() { openssl rand -base64 32 | tr -d '/+=' | cut -c1-32; }
set_var() {
  local key="$1" value="$2"
  if grep -q "^${key}=" .env; then
    # Use a delimiter that cannot appear in base64 or in the escaped PEM.
    sed -i.bak "s|^${key}=.*|${key}=${value}|" .env && rm -f .env.bak
  else
    echo "${key}=${value}" >> .env
  fi
}

for key in POSTGRES_PASSWORD GATEWAY_DB_PASSWORD BOOKING_DB_PASSWORD PAYMENTS_DB_PASSWORD RABBITMQ_PASSWORD BOOKING_APP_SECRET PAYMENTS_CLIENT_SECRET REVIEWS_CLIENT_SECRET; do
  set_var "$key" "$(rand)"
done
set_var SEED_ADMIN_PASSWORD "Admin-$(rand)"
set_var SEED_DEMO_PASSWORD "Demo-$(rand)"
set_var GRAFANA_PASSWORD "$(rand)"

key=$(openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072 2>/dev/null | awk '{printf "%s\\\\n", $0}')
set_var JWT_PRIVATE_KEY "\"${key}\""
chmod 600 .env
echo "Secrets written to .env (passwords: grep SEED_ .env)"
