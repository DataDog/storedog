#!/bin/sh
# Runs after restore.sql. Replaces the datadog user's fixed password with
# DATADOG_DB_PASSWORD. Statement logging is still off from
# 00-pause-statement-logging.sh and is also off for this session, so the password
# never reaches the Postgres logs. The last statements turn logging back on.
set -e

if [ -z "$DATADOG_DB_PASSWORD" ] || [ "$DATADOG_DB_PASSWORD" = "datadog" ]; then
  exit 0
fi

psql -v ON_ERROR_STOP=1 -v datadog_password="$DATADOG_DB_PASSWORD" --quiet --username "$POSTGRES_USER" >/dev/null <<EOF || { echo "zz-datadog-db-password.sh: could not set the datadog user's password" >&2; exit 1; }
SET log_statement = 'none';
SET log_min_duration_statement = -1;
SET log_min_error_statement = 'panic';
ALTER USER datadog WITH PASSWORD :'datadog_password';
ALTER SYSTEM RESET log_min_duration_statement;
ALTER SYSTEM RESET log_statement;
SELECT pg_reload_conf();
EOF
