#!/bin/sh
# Runs before restore.sql, which creates the datadog user with a fixed password.
# postgresql.conf logs every statement, so statement logging stays off until
# zz-datadog-db-password.sh has set the real password.
set -e

if [ -z "$DATADOG_DB_PASSWORD" ] || [ "$DATADOG_DB_PASSWORD" = "datadog" ]; then
  exit 0
fi

psql -v ON_ERROR_STOP=1 --quiet --username "$POSTGRES_USER" >/dev/null <<EOF || { echo "00-pause-statement-logging.sh: could not turn off statement logging" >&2; exit 1; }
ALTER SYSTEM SET log_min_duration_statement = -1;
ALTER SYSTEM SET log_statement = 'none';
SELECT pg_reload_conf();
EOF

# The reload is asynchronous. Wait up to 30 seconds for new sessions to see it,
# and stop the database setup if they never do.
tries=0
until [ "$(psql --username "$POSTGRES_USER" -tAc 'SHOW log_min_duration_statement')" = "-1" ]; do
  tries=$((tries + 1))
  if [ "$tries" -ge 150 ]; then
    echo "00-pause-statement-logging.sh: statement logging is still on after 30 seconds, stopping before restore.sql logs the datadog password" >&2
    exit 1
  fi
  sleep 0.2
done
