# AGENTS.md

This file provides guidance to AI coding agents (Claude Code, Codex, Cursor, Copilot, etc.) when working with code in this repository.

## What this is

Storedog is a Dockerized, polyglot demo e-commerce app used in Datadog Learning Center labs (learn.datadoghq.com). Its purpose is to produce realistic Datadog telemetry (APM, profiling, logs, RUM, DBM, Error Tracking), so instrumentation and Datadog config are first-class parts of each service, not incidental. Changes are judged by whether the app still runs in lab environments and still emits the expected telemetry.

## Running the stack

Everything runs through Docker Compose; there is no supported way to run services standalone on the host.

```sh
cp .env.template .env               # set DD_API_KEY, RUM app id/client token, etc.
docker compose -f docker-compose.dev.yml up -d     # or: make dev / make up ENV=dev
docker compose -f docker-compose.dev.yml logs -f <service>   # or: make logs <service> ENV=dev FOLLOW=f
docker compose -f docker-compose.dev.yml up -d --build <service>   # rebuild one service after changes
make help                            # list all Makefile targets (up, down, build, clean, backup-db, ...)
```

- `docker-compose.dev.yml` builds from `./services/*`, bind-mounts frontend and backend source (frontend runs `npm run dev` with hot reload), and sets `DD_ENV=development`.
- `docker-compose.yml` pulls prebuilt `ghcr.io/datadog/storedog/*` images (`STOREDOG_IMAGE_VERSION`, default `latest`) and is what the labs use. It deliberately sets fewer env vars and relies on in-image defaults. Keep that in mind before adding required env vars.
- `ENABLE_SSL` defaults to `true`. The proxy listens on 443, and port 80 is not published to the host by default. For plain `http://localhost`, uncomment the `'80:80'` mapping under `service-proxy`, or run with `ENABLE_SSL=false`.
- Kubernetes manifests mirroring the compose setup live in `k8s-manifests/` (and per-service `k8s-manifests/` dirs). Keep them in sync when you change env vars, ports or services.

## Tests / lint

There is no repo-wide test runner or CI test stage. CI (`.github/workflows/<service>.yml`) only builds multi-arch images and pushes them to GHCR on push to `main`, filtered by path. `release.yml` publishes all images with the release tag.

- Frontend: `cd services/frontend && npm run lint` (`next lint`), `npm run prettier-fix`, `npm run build`
- Discounts: `cd services/discounts && python -m unittest test.py` (single test: `python -m unittest test.TestWordsFunctions.test_get_random`)
- Ads (Java): `gradle clean build` runs inside the Dockerfile build. Tests use H2 in-memory, so `docker compose -f docker-compose.dev.yml build ads` exercises them.
- Backend: RSpec scaffolding exists in `services/backend/spec`, but it has essentially no specs.

## Architecture

All browser and inter-service HTTP traffic goes through **nginx (`service-proxy`)**, which routes by path prefix (`services/nginx/default.conf.template`, rendered with `envsubst` at startup):

| Path | Upstream |
|---|---|
| `/` | `frontend:3000` (Next.js) |
| `/services/backend` | `backend:4000` (Rails/Spree, headless API + `/admin`) |
| `/services/ads` | `ads:3030` (Java Spring by default; Python Flask variant is a drop-in with identical endpoints/port) |
| `/services/discounts` | `discounts:2814` (Flask) |
| `/services/dbm` | `dbm:7595` (optional; resolved at runtime so nginx doesn't crash when it's absent) |

nginx can also A/B-split ads traffic between two ads upstreams (`ADS_A_UPSTREAM`/`ADS_B_UPSTREAM`/`ADS_B_PERCENT`). If `ADS_B_PERCENT > 0` and the B upstream is unreachable, the proxy crash-loops.

- **Frontend** (`services/frontend`, Next.js 12 / React 17, pages router): calls Spree's `/api/v2/storefront` from `lib/api/*` server-side using `NEXT_PUBLIC_SPREE_API_HOST`. The browser instead uses the relative `/services/...` routes (`NEXT_PUBLIC_*_ROUTE`, `NEXT_PUBLIC_SPREE_CLIENT_HOST`). Server-side code is traced via `NODE_OPTIONS='--require dd-trace/init --require next-logger'` in the npm scripts (service `store-frontend-api`). Browser RUM uses `@datadog/browser-rum` (service `store-frontend`).
- **Backend** (`services/backend`): Spree on Rails, plus a **worker** container from the same image running Sidekiq (`WORKER=true`) with Redis. Both run under `ddprofrb exec`.
- **Postgres** (`services/postgres`): one DB shared by backend, ads and discounts. The image is seeded from `services/postgres/db/restore.sql`. After changing catalog data or product images in the backend, regenerate it with `sh ./scripts/backup-db.sh` (or `make backup-db`) while the stack is running, then rebuild the postgres image. The script prepends `scripts/prepend_db_statements.sql`, which creates the `datadog` monitoring user that the agent's postgres check depends on.
- **Puppeteer** (`services/puppeteer/scripts/puppeteer.js`): headless browser that generates RUM sessions against `STOREDOG_URL`.
- **dd-agent**: collects everything. Per-container log/integration config is set with `com.datadoghq.ad.*` Docker labels in the compose files. Each service sets `DD_SERVICE`/`DD_ENV`/`DD_VERSION` (unified service tagging), and profiling is enabled throughout.

### Deliberate failure modes

Several behaviors are intentional, to give labs something to observe. Don't "fix" them unless asked. They are toggled by `services/frontend/featureFlags.config.json`, which is read by the frontend:
- `dbm`: product ticker in `components/common/Navbar/Navbar.tsx` hitting the DBM service's slow query
- `error-tracking`: `components/common/Ad/Ad.tsx` sends a header value the ads service rejects (500s)
- `api-errors`: random 4xx/5xx in `pages/api/*`
- `product-card-frustration`: swaps in a product card whose thumbnails aren't linked (RUM frustration signals)

The discounts flow auto-applies a backend "Free shipping" promotion on success. This is a known hack.

## Conventions

- Dependency bumps arrive as automated PRs (e.g. "ADMS: vuln ddtrace ..."). Datadog tracer libraries (`ddtrace`, `dd-trace`, `dd-java-agent`, Ruby `datadog`) are core to the app's purpose.
- Outside contributions aren't accepted (Datadog-internal project).
