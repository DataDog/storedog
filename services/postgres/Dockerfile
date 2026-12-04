FROM postgres:15-alpine

# Install dcron, su-exec, and netcat for user switching and health checks
RUN apk update && apk add --no-cache dcron su-exec netcat-openbsd

# No default password. docker-compose.yml passes POSTGRES_PASSWORD and DATADOG_DB_PASSWORD.
ENV POSTGRES_USER=postgres

# Copy SQL dump and PostgreSQL configuration. The two scripts run before and after restore.sql
# on the first start to set the datadog user's password from DATADOG_DB_PASSWORD.
COPY ./scripts/00-pause-statement-logging.sh /docker-entrypoint-initdb.d/
COPY ./db/restore.sql /docker-entrypoint-initdb.d/
COPY ./scripts/zz-datadog-db-password.sh /docker-entrypoint-initdb.d/
RUN chmod 755 /docker-entrypoint-initdb.d/*.sh
COPY ./postgresql.conf /postgresql.conf

# Create log directory and set permissions
RUN mkdir -p /var/log/pg_log && \
  chown -R postgres:postgres /var/log/pg_log && \
  chmod -R 755 /var/log/pg_log

# Copy the cron job file
COPY ./scripts/cleanup-cron /etc/crontabs/root

# Copy and set the entrypoint script
COPY ./scripts/start-services.sh /usr/local/bin/start-services.sh
RUN chmod +x /usr/local/bin/start-services.sh

# Use the custom entrypoint script
ENTRYPOINT ["/usr/local/bin/start-services.sh"]

# Default command
CMD ["postgres", "-c", "config_file=/postgresql.conf"]
