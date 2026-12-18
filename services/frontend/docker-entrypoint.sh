#!/bin/bash
set -euo pipefail

BUILT_FEATURE_FLAGS=/app/.runtime-env/featureFlags.config.json

# Compare the parsed JSON so that formatting differences do not trigger a rebuild
feature_flags_changed() {
  ! node -e '
    const [a, b] = process.argv.slice(1).map((file) => JSON.stringify(require(file)))
    process.exit(a === b ? 0 : 1)
  ' /app/featureFlags.config.json "$BUILT_FEATURE_FLAGS"
}

# The feature flags are imported at build time. If someone mounts a different file
# (Compose volume or Kubernetes ConfigMap), rebuild so the new flags take effect.
if feature_flags_changed; then
  echo "featureFlags.config.json changed, rebuilding the app..."
  /app/runtime-env.sh build
  cp /app/featureFlags.config.json "$BUILT_FEATURE_FLAGS"
fi

/app/runtime-env.sh inject

exec "$@"
