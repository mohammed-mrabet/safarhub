#!/usr/bin/env bash
# Builds deploy/k8s/overlays/ci/secrets.env from the root .env (scripts/generate-secrets.sh).
# Kustomize env files take values literally: drop the quotes around the PEM key.
set -euo pipefail
cd "$(dirname "$0")/../.."
[ -f .env ] || { echo ".env missing: run scripts/generate-secrets.sh first" >&2; exit 1; }
sed -e 's/^\(JWT_PRIVATE_KEY=\)"\(.*\)"$/\1\2/' .env | grep -E '^[A-Z_]+=.' | grep -vE '^(RATE_|RATES_)' > deploy/k8s/overlays/ci/secrets.env
grep -q '^RABBITMQ_USER=' deploy/k8s/overlays/ci/secrets.env || echo 'RABBITMQ_USER=safarhub' >> deploy/k8s/overlays/ci/secrets.env
chmod 600 deploy/k8s/overlays/ci/secrets.env
echo "deploy/k8s/overlays/ci/secrets.env written"
