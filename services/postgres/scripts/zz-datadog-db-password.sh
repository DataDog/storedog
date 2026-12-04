#!/bin/sh
# Runs on the database's first start, after restore.sql, which creates the datadog user with a
# fixed password. Statement logging is still off from 00-pause-statement-logging.sh, and is also
# off for this session, so neither password reaches the Postgres logs. The last statements turn
# logging back on for the server.
psql -v ON_ERROR_STOP=1 --quiet --username "$POSTGRES_USER" >/dev/null <<EOF || { echo "zz-datadog-db-password.sh: could not set the datadog user's password" >&2; exit 1; }
SET log_statement = 'none';
SET log_min_duration_statement = -1;
SET log_min_error_statement = 'panic';
ALTER USER datadog WITH PASSWORD '$DATADOG_DB_PASSWORD';
ALTER SYSTEM RESET log_min_duration_statement;
ALTER SYSTEM RESET log_statement;
SELECT pg_reload_conf();
EOF

# The postgres healthcheck requires this file. If any first-start step fails, it's never
# written, so a restart that reuses the partly set up data folder never reports healthy, and
# docker compose up fails instead of starting Storedog on half-loaded data.
touch "$PGDATA/storedog-init-complete"
