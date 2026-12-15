#!/bin/sh
set -eu
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" \
  -v gateway_password="$GATEWAY_DB_PASSWORD" -v booking_password="$BOOKING_DB_PASSWORD" -v payments_password="$PAYMENTS_DB_PASSWORD" \
  -f /docker-entrypoint-initdb.d/init.sql.tpl
