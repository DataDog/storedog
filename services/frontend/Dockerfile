FROM node:24 AS base

# install datadog-ci
RUN npm install -g @datadog/datadog-ci

ARG DD_GIT_REPOSITORY_URL
ARG DD_GIT_COMMIT_SHA

# Defaults for the NEXT_PUBLIC_* routes. Override them with environment variables at runtime.
ENV NEXT_TELEMETRY_DISABLED=1 \
  NEXT_PUBLIC_ADS_ROUTE=/services/ads \
  NEXT_PUBLIC_DISCOUNTS_ROUTE=/services/discounts \
  NEXT_PUBLIC_DBM_ROUTE=/services/dbm \
  NEXT_PUBLIC_FRONTEND_API_ROUTE=http://service-proxy:80 \
  NEXT_PUBLIC_SPREE_API_HOST=http://service-proxy/services/backend \
  NEXT_PUBLIC_SPREE_CLIENT_HOST=/services/backend \
  NEXT_PUBLIC_SPREE_IMAGE_HOST=/services/backend \
  NEXT_PUBLIC_SPREE_ALLOWED_IMAGE_DOMAIN=service-proxy \
  DD_GIT_REPOSITORY_URL=${DD_GIT_REPOSITORY_URL} \
  DD_GIT_COMMIT_SHA=${DD_GIT_COMMIT_SHA}

WORKDIR /app
COPY package*.json ./
RUN npm ci

# Development: source is bind-mounted by docker-compose.dev.yml and Next.js hot reloads
FROM base AS development
COPY . .
EXPOSE 3000
CMD ["npm", "run", "dev"]

# Production: build once at image build time. docker-entrypoint.sh injects the
# runtime configuration (RUM credentials, routes) when the container starts.
FROM base AS production
COPY . .
RUN ./runtime-env.sh build && \
  mkdir -p .runtime-env && \
  cp featureFlags.config.json .runtime-env/featureFlags.config.json
EXPOSE 3000
ENTRYPOINT ["./docker-entrypoint.sh"]
CMD ["npm", "run", "start"]
