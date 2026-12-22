#!/bin/bash
# Next.js inlines NEXT_PUBLIC_* values at build time. To build once and still configure the
# image when the container starts, `build` inlines a placeholder for each variable and
# `inject` swaps the placeholders for the container's environment values.
#
#   runtime-env.sh build    Build the app with placeholders (image build time)
#   runtime-env.sh inject   Replace the placeholders with environment values (container start)
set -euo pipefail

cd /app

RUNTIME_VARS=(
  NEXT_PUBLIC_ADS_ERROR_RATE
  NEXT_PUBLIC_ADS_ROUTE
  NEXT_PUBLIC_DBM_ROUTE
  NEXT_PUBLIC_DD_APPLICATION_ID
  NEXT_PUBLIC_DD_CLIENT_TOKEN
  NEXT_PUBLIC_DD_ENV
  NEXT_PUBLIC_DD_SERVICE_FRONTEND
  NEXT_PUBLIC_DD_SITE
  NEXT_PUBLIC_DD_VERSION_FRONTEND
  NEXT_PUBLIC_DISCOUNTS_ROUTE
  NEXT_PUBLIC_FRONTEND_API_ROUTE
  NEXT_PUBLIC_SPREE_ALLOWED_IMAGE_DOMAIN
  NEXT_PUBLIC_SPREE_API_HOST
  NEXT_PUBLIC_SPREE_CLIENT_HOST
  NEXT_PUBLIC_SPREE_IMAGE_HOST
)

PLACEHOLDER_PATTERN='__RUNTIME_NEXT_PUBLIC_[A-Z_]*__'
PRISTINE_DIR=/app/.runtime-env/pristine
FILE_LIST=/app/.runtime-env/files.txt

default_for() {
  case "$1" in
    NEXT_PUBLIC_ADS_ERROR_RATE) echo "0.25" ;;
    NEXT_PUBLIC_DD_APPLICATION_ID) echo "DD_APPLICATION_ID-not-set" ;;
    NEXT_PUBLIC_DD_CLIENT_TOKEN) echo "DD_CLIENT_TOKEN-not-set" ;;
    NEXT_PUBLIC_DD_ENV) echo "production" ;;
    NEXT_PUBLIC_DD_SERVICE_FRONTEND) echo "store-frontend" ;;
    NEXT_PUBLIC_DD_SITE) echo "datadoghq.com" ;;
    NEXT_PUBLIC_DD_VERSION_FRONTEND) echo "1.0.0" ;;
    *) echo "" ;;
  esac
}

escape_for_sed() {
  printf '%s' "$1" | sed -e 's/[\/&|]/\\&/g'
}

build() {
  for name in "${RUNTIME_VARS[@]}"; do
    export "$name=__RUNTIME_${name}__"
  done
  npm run build

  rm -rf "$PRISTINE_DIR"
  mkdir -p "$PRISTINE_DIR"
  grep -rlE "$PLACEHOLDER_PATTERN" .next --exclude-dir=cache --include='*.js' --include='*.json' > "$FILE_LIST" || true
  # Keep untouched copies so that inject can run again when the container restarts with new values
  xargs -a "$FILE_LIST" -I{} cp --parents {} "$PRISTINE_DIR"
  echo "Inlined runtime placeholders in $(wc -l < "$FILE_LIST") files"
}

inject() {
  cp -r "$PRISTINE_DIR"/.next/. .next/

  local sed_args=()
  for name in "${RUNTIME_VARS[@]}"; do
    local value="${!name-}"
    [ -z "$value" ] && value="$(default_for "$name")"
    sed_args+=(-e "s|__RUNTIME_${name}__|$(escape_for_sed "$value")|g")
  done

  xargs -a "$FILE_LIST" sed -i "${sed_args[@]}"
  echo "Injected runtime environment (RUM application ID: $(printf '%s' "${NEXT_PUBLIC_DD_APPLICATION_ID:-}" | cut -c1-8)..., site: ${NEXT_PUBLIC_DD_SITE:-datadoghq.com})"
}

case "${1:-}" in
  build) build ;;
  inject) inject ;;
  *) echo "Usage: $0 build|inject" >&2; exit 1 ;;
esac
