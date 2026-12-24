# AGENTS.md

This file provides guidance to AI coding agents (Claude Code, Codex, Cursor, Copilot, etc.) when working with code in this repository.

## What this is

Storedog is a Dockerized, polyglot demo e-commerce app used in Datadog Learning Center labs (learn.datadoghq.com). Its purpose is to produce realistic Datadog telemetry (APM, profiling, logs, RUM, DBM, Error Tracking), so instrumentation and Datadog config are first-class parts of each service, not incidental. Changes are judged by whether the app still runs in lab environments and still emits the expected telemetry.

## Running the stack

The stack runs as containers, either with **Docker Compose** (local development and most labs) or on **Kubernetes**. There is no supported way to run services standalone on the host. Both deployments define the same services, env vars and ports, so keep `docker-compose*.yml` and the manifests in `k8s-manifests/` (plus per-service `services/*/k8s-manifests/`) in sync when changing any of them.

### Docker Compose

```sh
cp .env.template .env               # set DD_API_KEY, RUM app id/client token, etc.
docker compose -f docker-compose.dev.yml up -d     # or: make dev / make up ENV=dev
docker compose -f docker-compose.dev.yml logs -f <service>   # or: make logs <service> ENV=dev FOLLOW=f
docker compose -f docker-compose.dev.yml up -d --build <service>   # rebuild one service after changes
make help                            # list all Makefile targets (up, down, build, clean, backup-db, ...)
```

- Compose services use healthchecks (frontend, backend, discounts, postgres, redis) with `depends_on: condition: service_healthy`. The checks only run frequently until the first success (`start_interval`, 24h `interval`). Don't restore a short `interval`, which adds noise to lab telemetry. Don't reintroduce `wait-for-it` or a frontend `command` override. The frontend image's entrypoint handles startup.
- `docker-compose.dev.yml` builds from `./services/*`, bind-mounts frontend and backend source (frontend runs `npm run dev` with hot reload), and sets `DD_ENV=development`.
- `docker-compose.yml` pulls prebuilt `ghcr.io/datadog/storedog/*` images (`STOREDOG_IMAGE_VERSION`, default `latest`) and is what the labs use. It deliberately sets fewer env vars and relies on in-image defaults. Keep that in mind before adding required env vars.
- `ENABLE_SSL` defaults to `true`. The proxy then needs a certificate (Instruqt-provisioned or mounted) and fails to start without one. Port 80 is not published to the host by default.

When a user asks to run Storedog locally with Compose, walk them through these steps:

1. **Check Docker:** `docker info` succeeds, `docker compose version` works, and Docker Engine is 25 or later (healthchecks use `start_interval`). Puppeteer is `linux/amd64` in compose, so Apple Silicon needs emulation (Rosetta or QEMU) for it.
2. **Fill in `.env`:** `cp .env.template .env` (it's gitignored). Ask the user to fill in `DD_API_KEY`, `NEXT_PUBLIC_DD_APPLICATION_ID` and `NEXT_PUBLIC_DD_CLIENT_TOKEN` themselves (`DD_APP_KEY` isn't used by any Compose service, so it can stay empty); never echo or commit their values. Everything else has working defaults.
3. **Choose SSL or plain HTTP:** for local runs without a certificate, uncomment `ENABLE_SSL=false` in `.env` and uncomment `- '80:80'` under `service-proxy` in `docker-compose.dev.yml`. Both are needed for `http://localhost`. Don't commit the port-mapping change: the labs rely on it being off.
4. **Start the stack:** `docker compose -f docker-compose.dev.yml up -d`. The first build takes several minutes.
5. **Verify:** `docker compose -f docker-compose.dev.yml ps` shows every container up (`service-proxy` restart-looping usually means SSL is still on). Open `http://localhost`; nginx serves a loading page until the frontend is ready. Within a few minutes, APM services and RUM sessions show up in Datadog under `env:development` (or `DD_ENV`).

### Kubernetes

When a user asks to run Storedog on Kubernetes, walk them through these steps in order. Run each check, and stop to ask when a decision is theirs. `k8s-manifests/README.md` is the full reference; this section is the order to follow and the traps to avoid.

**1. Check the context before changing anything.**
- `kubectl config current-context` and `kubectl get nodes`. Confirm with the user that this is the cluster they intend to use; the flow installs cluster-wide resources (Datadog Operator, possibly a StorageClass).
- Check that `kubectl`, `helm` and `envsubst` are installed (plus `docker` if building images).
- Identify the cluster type (kind, minikube, k3s, Rancher Desktop, cloud, Instruqt VM) and the node architecture (`kubectl get nodes -o wide`), because they decide steps 2–5.
- Check free disk on the node (`kubectl describe node | grep -A6 Conditions`). The images need several GB, and on a nearly full local VM (often Docker build cache, see `docker system df`) the kubelet evicts pods with `DiskPressure`. Ask before pruning anything.

**2. Collect inputs.** Ask the user to export these in their shell. Never echo secret values or write them to files.
- Secrets: `DD_API_KEY`, `DD_APP_KEY`, `DD_APPLICATION_ID`, `DD_CLIENT_TOKEN` (RUM), plus two generated passwords the user doesn't need to see: `POSTGRES_PASSWORD` and `DATADOG_DB_PASSWORD` (`openssl rand -hex 16` each). `datadog-secret` must contain an `app-key`, but it's only used by the Cluster Agent's External Metrics Server, which isn't enabled. Guide the user to create a service-account-owned application key scoped to `timeseries_query` only (see "Create the Datadog application key" in `k8s-manifests/README.md`), never an unscoped key with all their permissions. If `pup` is installed, offer to run the README's `pup` steps for them. `pup auth login` opens a browser, so the user runs that step themselves.
- Images: `REGISTRY_URL` and `SD_TAG`. The default recommendation is the published images, `REGISTRY_URL=ghcr.io/datadog/storedog`. `latest` and release tags from `1.6.0` on are multi-arch (amd64/arm64), except `puppeteer`, which is amd64-only (its base image has no arm64 build; arm64 nodes need emulation for that one pod). Older release tags (`1.5.2` and earlier) are **amd64-only**: on arm64 nodes (Apple Silicon with Rancher Desktop, kind, minikube…) they run under emulation and the frontend's `next build` segfaults (`qemu: uncaught target signal 11`), so use `1.6.0` or later, or `latest`. Pick a release tag with `git tag --sort=-v:refname | grep -E '^[0-9]'`. Check with `docker buildx imagetools inspect ghcr.io/datadog/storedog/frontend:$SD_TAG`. Build into a local registry (`localhost:5000`, see the README) only when testing local code changes.
- Datadog site: `DD_SITE` sets the site for both the Datadog Agent (`datadog/datadog-agent.yaml`) and RUM (`NEXT_PUBLIC_DD_SITE`). Export it before running `envsubst`. If it's unset, the Agent and RUM fall back to US1 (`datadoghq.com`). For any other site (EU, US3, US5, AP1…), export `DD_SITE` explicitly.
- Versions/env: `DD_ENV` (e.g. `storedog-k8s`), `DD_VERSION_ADS`, `DD_VERSION_BACKEND`, `DD_VERSION_DISCOUNTS`, `DD_VERSION_NGINX`, `NEXT_PUBLIC_DD_VERSION_FRONTEND`.
- `ENABLE_SSL`: must be exported explicitly. Use `false` on any cluster without Instruqt/GCP instance metadata (kind, minikube, most laptops). With `true`, the proxy downloads its certificate from that metadata and crash-loops without it.
- `STOREDOG_URL`: Puppeteer's target URL in `k8s-manifests/fake-traffic/puppeteer.yaml`. Export before `envsubst`, for example `export STOREDOG_URL=${STOREDOG_URL:-http://service-proxy.storedog.svc.cluster.local}`. Labs use the public app URL so RUM Session Replay can load assets.
- Before applying anything, verify that every variable is non-empty (e.g. `grep -rho '\${[A-Z_]*}' k8s-manifests | sort -u` lists them all). `envsubst` silently replaces unset variables with empty strings, so mistakes show up later as broken pods, not as errors.

**3. Install the Datadog Agent.**
```sh
helm repo add datadog https://helm.datadoghq.com && helm repo update
helm install datadog-operator datadog/datadog-operator
kubectl create secret generic datadog-secret --from-literal api-key="$DD_API_KEY" --from-literal app-key="$DD_APP_KEY" --from-literal datadog-db-password="$DATADOG_DB_PASSWORD"
envsubst < k8s-manifests/datadog/datadog-agent.yaml | kubectl apply -f -
```

**4. Storage (only if needed).** Run `kubectl get storageclass` first. If the cluster already has a default StorageClass (kind, minikube and cloud clusters do), **skip** `k8s-manifests/cluster-setup/`. It defines a default class named `standard`, which clashes with minikube's existing `standard`. On bare clusters without one, run `kubectl apply -R -f k8s-manifests/cluster-setup/`.

**5. Deploy Storedog.**
```sh
kubectl create namespace storedog
kubectl create secret generic storedog-secrets -n storedog \
  --from-literal=POSTGRES_PASSWORD="$POSTGRES_PASSWORD" --from-literal=DATADOG_DB_PASSWORD="$DATADOG_DB_PASSWORD"
kubectl create secret generic datadog-secret -n storedog \
  --from-literal=dd_application_id="$DD_APPLICATION_ID" --from-literal=dd_client_token="$DD_CLIENT_TOKEN"
for f in k8s-manifests/storedog-app/*/*.yaml; do envsubst < "$f" | kubectl apply -n storedog -f -; done
kubectl create namespace fake-traffic
export STOREDOG_URL=${STOREDOG_URL:-http://service-proxy.storedog.svc.cluster.local}
envsubst < k8s-manifests/fake-traffic/puppeteer.yaml | kubectl apply -f -
```
`service-proxy` publishes port 443 on its node with `hostPort`. On k3s-based clusters with the bundled Traefik (Rancher Desktop, k3s, k3d), Traefik already holds port 443 and the pod stays `Pending` ("didn't have free ports"). Either disable Traefik (Rancher Desktop: Preferences > Kubernetes > uncheck Traefik), or remove the host port and use port-forward:
```sh
kubectl -n storedog patch deployment service-proxy --type=json \
  -p '[{"op":"remove","path":"/spec/template/spec/containers/0/ports/1/hostPort"}]'
```
Puppeteer reads `STOREDOG_URL` from the shell at `envsubst` time. If the user picked another namespace, set `STOREDOG_URL` to that namespace's cluster DNS name. In labs, set it to the public URL so Session Replay loads images.

**6. Verify.**
- `kubectl get pods -n storedog -w` until everything is `Running`, and `kubectl get pvc -n storedog` shows `Bound`. Backend and worker wait on postgres/redis, so early restarts are normal for a minute or two.
- For `CrashLoopBackOff`, run `kubectl logs <pod> -n storedog --previous`. Common causes: `service-proxy` with `ENABLE_SSL=true` and no certificate; an empty image tag from an unset `SD_TAG`/`REGISTRY_URL`; a release image older than `1.6.0` (amd64-only) on an arm64 node (frontend segfaults under qemu); PVCs stuck `Pending` (no default StorageClass). Pods `Evicted`/`Pending` with untolerated taints point to node `DiskPressure`; after freeing disk, delete the failed pods (`kubectl delete pods -n storedog --field-selector=status.phase=Failed`).
- Open the app. `service-proxy` publishes only port 443 on its node (Instruqt/VMs: open `https://<node-ip>`). On kind/minikube/Docker Desktop/Rancher Desktop (or after removing the host port), use `kubectl port-forward -n storedog svc/service-proxy 8080:80` and open `http://localhost:8080`.
- In Datadog, confirm that APM services (`store-frontend-api`, `store-backend`, `store-worker`, `store-ads`, `store-discounts`, `service-proxy`) and RUM sessions for `store-frontend` (from Puppeteer) appear under `env:$DD_ENV` within a few minutes.

**Iterating / teardown.** To reapply one manifest: `envsubst < k8s-manifests/storedog-app/deployments/<svc>.yaml | kubectl apply -n storedog -f -`. To restart a service: `kubectl rollout restart deployment -n storedog <svc>`. To reset everything: `kubectl delete namespace storedog fake-traffic` (cluster components and the operator can stay).

## Tests / lint

There is no repo-wide test runner or CI test stage. CI (`.github/workflows/<service>.yml`) only builds multi-arch images and pushes them to GHCR on push to `main`, filtered by path. `release.yml` publishes all images with the release tag.

- Frontend: `cd services/frontend && npm run lint` (`next lint`), `npm run prettier-fix`, `npm run build`
- Discounts: `cd services/discounts && python -m unittest test.py` (single test: `python -m unittest test.TestWordsFunctions.test_get_random`)
- Ads (Java): `gradle clean build` runs inside the Dockerfile build. Tests use H2 in-memory, so `docker compose -f docker-compose.dev.yml build ads` exercises them.
- Compose transform scripts: `cd scripts && python3 -m unittest test_transform_compose test_transform_compose_frontend`. `make prepare-release` uses them to generate `docker-compose.generated.yml` for comparison with `docker-compose.yml`, which stays hand-maintained.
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

- **Frontend** (`services/frontend`, Next.js 12 / React 17, pages router): calls Spree's `/api/v2/storefront` from `lib/api/*` server-side using `NEXT_PUBLIC_SPREE_API_HOST`. The browser instead uses the relative `/services/...` routes (`NEXT_PUBLIC_*_ROUTE`, `NEXT_PUBLIC_SPREE_CLIENT_HOST`). Server-side code is traced via `NODE_OPTIONS='--require dd-trace/init --require next-logger'` in the npm scripts (service `store-frontend-api`). Browser RUM uses `@datadog/browser-rum` (service `store-frontend`). The production image builds once with `__RUNTIME_NEXT_PUBLIC_*__` placeholders, and `docker-entrypoint.sh` substitutes the real environment values at container start (see `services/frontend/README.md`). It rebuilds at start only if a mounted `featureFlags.config.json` differs from the baked one.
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
