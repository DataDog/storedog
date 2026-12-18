# Frontend service

## Description

The frontend services is a JavaScript application that uses the Next.js React framework. It includes it's own set of API routes, which are used to fetch data from the backend services.


## Docker image

The `Dockerfile` has two build targets:

- `development`: runs `npm run dev` with hot reload. `docker-compose.dev.yml` uses this target.
- `production` (default): runs `next build` once while building the image, then starts with `npm run start`.

### Runtime configuration

Next.js inlines `NEXT_PUBLIC_*` values into the JavaScript at build time. To keep one image usable in any environment, the production build uses placeholders such as `__RUNTIME_NEXT_PUBLIC_DD_APPLICATION_ID__`. When the container starts, `docker-entrypoint.sh` calls `runtime-env.sh inject`, which replaces each placeholder with the value of the matching environment variable. Set these variables in Compose or Kubernetes the same way as before, including the RUM application ID, client token, `DD_SITE`, env, version and the route prefixes.

The tracer (`dd-trace`) is not part of this step. `npm run start` loads it through `NODE_OPTIONS`, and it reads its `DD_*` variables at runtime.

### Feature flags

`featureFlags.config.json` is compiled into the build. If you mount a different file at `/app/featureFlags.config.json` (for example, from a Kubernetes ConfigMap), the entrypoint detects the change at start and runs `next build` again before it starts the app. Unchanged flags skip the rebuild.
