# Storedog

Storedog is a Dockerized e-commerce site used primarily in labs run at [learn.datadoghq.com](https://learn.datadoghq.com). It consists of multiple services:

- **Frontend**: A Next.js app that serves the homepage and product pages.
- **Backend**: A Rails app built using the Spree e-commerce framework that provides the main product catalog and order management APIs. Also includes a Redis cache.
- **Ads**: A service that serves banner ads to the homepage. The Java version of the service is primarily used, but see [the Python service's README](./services/ads/python/README.md) for details on how to run that one in it's place
- **Discounts**: A Python service that provides a discount API for the frontend.
- **Postgres**: A Postgres database that stores the product catalog and order data, as well as the Discount service's data.
- **Nginx**: A reverse proxy that routes requests to the appropriate service. Also known as `service-proxy`. 
- **DBM**: An optional Python service that runs a long-running query to demonstrate Database Monitoring. See [the DBM service's README](./services/dbm/README.md) for details on how to run this service.
- **The Datadog Agent**: collects metrics and traces from the other services and sends them to Datadog.
- **Puppeteer**: A Node.js service that runs a headless browser to generate RUM data for the frontend.

> [!NOTE]
> This application is built and tested to run within [Datadog Learning Center](https://learn.datadoghq.com/) lab environments. This application can be run outside of the Datadog Learning Center lab environments, but some features may not work as expected. 
> 
> This documentation includes instructions for running the application locally and in lab environments.

Many parts of this application were intentionally modified to introduce performance issues, security vulnerabilities, and other intentionally problematic code. This is to help you learn how to use Datadog to troubleshoot and fix these issues. This application is not intended to be used in production.

## Local development

The Storedog application comes pre-configured with default environment variable values for all services. You just need to run `docker compose -f docker-compose.dev.yml up -d` and you're good to go. These defaults are baked into the following files for your convenience and reference:

- Service Dockerfiles
- docker-compose.dev.yml
- .env.template

> [!NOTE]
> The production `docker-compose.yml` file is primarily used for lab environments. If you want to run the application in production, you can use the `docker-compose.yml` file, but you'll need to set image versions or build local images of the services.
>
> You'll also notice the `docker-compose.yml` file has less environment variables set. This is to make it easier to run in lab environments and rely more on default values.

The only values you need to provide are your Datadog credentials to enable Datadog features. You can set these in the Docker Compose file, on the host, or in a `.env` file. If you use the `.env` file, you can use the `.env.template` file as a reference for the available variables.

See the [Environment Variables](#environment-variables) section below for more details on the available environment variables.

> [!WARNING]
> While you can mix and match the environment variables in the Docker Compose file, host, and `.env` file, be mindful of the order of precedence. See the [Docker Compose documentation](https://docs.docker.com/compose/compose-file/compose-file-v3/#environment-variables) for more details.

### Using the Docker Compose file

1. Go into the Docker Compose file and set or overwrite the environment variables you need to override.

  ```yaml
  environment:
    - DD_API_KEY=your_datadog_api_key
    - DD_APP_KEY=your_datadog_app_key
  ```

### Using the host

1. Set the environment variables in your shell

  ```sh
  export DD_API_KEY=your_datadog_api_key
  export DD_APP_KEY=your_datadog_app_key
  ```

### Using the `.env` file

1. Copy the environment template:

  ```sh
  cp .env.template .env
  ```

1. Open the `.env` file and provide your Datadog credentials:
   - `DD_API_KEY`: Required for Datadog Agent and APM
   - `DD_APP_KEY`: Optional for Docker Compose (no service uses it)
   - `NEXT_PUBLIC_DD_APPLICATION_ID`: Required for RUM in frontend service
   - `NEXT_PUBLIC_DD_CLIENT_TOKEN`: Required for RUM in frontend service

   You can find or create these values in your Datadog organization. All other variables have sensible defaults and can be left as-is, except for `ENABLE_SSL` in the next step.

1. Uncomment `ENABLE_SSL=false` in the `.env` file.

   SSL is enabled by default, and the `service-proxy` container fails to start without a certificate. A local environment has neither GCP instance metadata nor a mounted certificate, so disable SSL for local development. See [SSL/TLS on the service proxy](#ssltls-on-the-service-proxy) for details and for how to test with a local certificate.

1. Uncomment the `'80:80'` port mapping under `service-proxy` in `docker-compose.dev.yml`.

   The compose files don't publish port `80` to your machine by default, so `http://localhost` doesn't work until you do. Containers reach each other on port `80` over the Docker network without this mapping.

### Starting the application

1. Start the application:

  ```sh
  docker compose -f docker-compose.dev.yml up -d
  ```

  > [!NOTE]
  > You can also use the commands in the [Makefile](./Makefile) to start the application. For example, `make dev` will start the application in development mode.
  >
  > Run `make help` to see all of the available commands.

1. Visit http://localhost to use the app. The homepage will take a few seconds to load as the backend services initialize.

   If you see a 502 error for an extended period, check the service health with:

   ```sh
   docker compose -f docker-compose.dev.yml logs <service-name>
   ```

> [!NOTE]
> `docker-compose.dev.yml` builds the frontend from the `development` target of its `Dockerfile` and runs `npm run dev` with hot reload. The published image (`docker-compose.yml`) uses the `production` target, which runs `next build` while the image builds. To try the production frontend from your local source, run `make frontend-prod` and then `make up ENV=dev-frontend-prod`.

### Healthchecks

The `frontend`, `backend`, `discounts`, `postgres`, and `redis` services use healthchecks so dependent services start in the right order. Labs run for about an hour, so the checks only matter at startup.

- Docker Engine 25 or later is required, because the checks use `start_interval`. Run `docker version` to see your version.
- Docker runs each check every 2 seconds until it passes for the first time. Compose then starts the dependent services right away.
- After the first success, Docker waits 24 hours before the next check. This keeps repeated healthcheck traffic out of your Datadog data.
- A service has 5 minutes (`start_period`) to pass. If it doesn't, Docker marks it `unhealthy` and Compose stops with an error.
- `docker ps` can still show `healthy` after a service breaks. Use the service logs or Datadog to check a running service.
- On Kubernetes, the `frontend` liveness and readiness probes only check that port `3000` accepts connections, so they don't add homepage traces to your Datadog data.

## Environment Variables

### Core Datadog Variables

These variables must be set for core functionality with Datadog, but will not affect the application's behavior. Find these values in your Datadog organization's settings, you'll need to create a RUM application for the `DD_APPLICATION_ID` and `DD_CLIENT_TOKEN` values.

- `DD_API_KEY`: Your Datadog API key (required for monitoring)
- `DD_APP_KEY`: Your Datadog application key. Not used by the Docker Compose services. On Kubernetes it is required in the `datadog-secret`; see [Create the Datadog application key](./k8s-manifests/README.md#create-the-datadog-application-key) for the minimal scope
- `NEXT_PUBLIC_DD_APPLICATION_ID`: Datadog RUM application ID (required for RUM in frontend service)
- `NEXT_PUBLIC_DD_CLIENT_TOKEN`: Datadog RUM client token (required for RUM in frontend service)

### Frontend Service Variables

The production frontend image reads these variables when the container starts. It builds once with placeholders and `docker-entrypoint.sh` replaces them with the values below, so one image works in any environment. See [`services/frontend/README.md`](./services/frontend/README.md#runtime-configuration).

- `NEXT_PUBLIC_ADS_ROUTE`: Route to the ads service (default: `/services/ads`)
- `NEXT_PUBLIC_DISCOUNTS_ROUTE`: Route to the discounts service (default: `/services/discounts`)
- `NEXT_PUBLIC_DBM_ROUTE`: Route to the DBM service (default: `/services/dbm`)
- `NEXT_PUBLIC_FRONTEND_API_ROUTE`: Frontend API host (default: `http://service-proxy:80`)
- `NEXT_PUBLIC_SPREE_API_HOST`: Spree API host (default: `http://service-proxy/services/backend`)
- `NEXT_PUBLIC_SPREE_CLIENT_HOST`: Spree client host (default: `/services/backend`)
- `NEXT_PUBLIC_SPREE_IMAGE_HOST`: Spree image host (default: `/services/backend`)
- `NEXT_PUBLIC_SPREE_ALLOWED_IMAGE_DOMAIN`: Allowed image domain (default: `service-proxy`)

> [!NOTE]
> You'll notice some need the `http://service-proxy` prefix is used in some of the variables. The reason for this difference those specific calls are made from Next.js API routes, which require a full URL to the service. 
>
> The ones without the `http://service-proxy` prefix are used in the frontend service's `fetch` calls, which are made from the browser and are caught by the nginx service, because it intercepts calls to Next.js API routes and routes them to the appropriate service.

### Database Variables

- `POSTGRES_USER`: Database username (default: `postgres`)
- `POSTGRES_PASSWORD`: Database password (default: `postgres`). Generate a random value in setup scripts. See [Setup script guidance](#setup-script-guidance-docker).
- `DATADOG_DB_PASSWORD`: Password for the `datadog` monitoring user that the Agent's Postgres check uses (default: `datadog`). The `postgres` image sets it on the first start of an empty database, with statement logging paused so the password never reaches the logs. Passed to both the `postgres` and `dd-agent` services, because the check reads it through `%%env_DATADOG_DB_PASSWORD%%`. Changing it later has no effect on an existing database volume.
- `DB_HOST`: PostgreSQL host (default: `postgres`)
- `DB_PORT`: PostgreSQL port (default: `5432`)
- `DB_POOL`: Database connection pool size (default: `25`)

#### Setup script guidance (Docker)

The `postgres` default is for local development. When a setup script deploys Storedog with Docker Compose, generate random passwords before you start the containers:

```bash
export POSTGRES_PASSWORD=$(openssl rand -hex 16)
export DATADOG_DB_PASSWORD=$(openssl rand -hex 16)
echo "POSTGRES_PASSWORD=${POSTGRES_PASSWORD}" >> .env
echo "DATADOG_DB_PASSWORD=${DATADOG_DB_PASSWORD}" >> .env
docker compose up -d
```

### Backend and Worker Variables

- `REDIS_URL`: Redis connection URL (default: `redis://redis:6379/0`)
- `MAX_THREADS`: Maximum worker threads (default: `5`)
- `RAILS_ENV`: Rails environment (default: `production`)

### Datadog Configuration Variables

Common Datadog variables that can be set in application services:

- `DD_ENV`: Environment name
- `DD_SITE`: Datadog site (e.g., `datadoghq.com`, `datadoghq.eu`)
- `DD_HOSTNAME`: Override default hostname
- `DD_LOGS_INJECTION`: Enable log injection into traces. Some languages' trace libraries turn this on by default, but we turn it on explicitly to prevent confusion.
- `DD_PROFILING_ENABLED`: Enable the Continuous Profiler 
- `DD_RUNTIME_METRICS_ENABLED`: Enable runtime metrics

Service-specific versions:
- `DD_VERSION_FRONTEND`: Frontend version (default: `1.0.0`)
- `DD_VERSION_BACKEND`: Backend version (default: `1.0.0`)
- `DD_VERSION_DISCOUNTS`: Discounts service version (default: `1.0.0`)
- `DD_VERSION_ADS`: Ads service version (default: `1.0.0`)
- `DD_VERSION_ADS_PYTHON`: Ads Python service version (default: `1.0.0`)
- `DD_VERSION_NGINX`: nginx service version (default: `1.28.0`)
- `DD_VERSION_POSTGRES`: PostgreSQL service version (default: `15.0`)
- `DD_VERSION_REDIS`: Redis version (default: `6.2`)

> [!NOTE]
> Most of the time, these service versions will remain at the same version as one another. The reason for having them defined separately is to allow for the ability to change the version of one service without having to change the version of all of the other services, something that may be common when working in a lab environment.

### Puppeteer user session simulation variables

Puppeteer service configuration:
- `STOREDOG_URL`: Application URL to run user sessions on (default: `http://service-proxy:80`) 
  - In lab environments, use the URL running on the host instead to have more realistic looking URLs in your session data.

  ```
  STOREDOG_URL=$HOSTNAME.$_SANDBOX_ID.instruqt.io
  ```

  > [!NOTE]
  > The `$HOSTNAME` and `$_SANDBOX_ID` variables are automatically set by Instruqt. Notice how this differs from what is used in the Storedog website tab in lab environments (`https://[HOSTNAME]-[PORT]-[PARTICIPANT_ID].env.play.instruqt.com`), as that is for authenticated traffic and the Puppeteer service is using an unauthenticated session.
  >
  > There is no need for a port in the URL, as the nginx service is configured to listen on port 80.

- `PUPPETEER_TIMEOUT`: Sets max timeout for Puppeteer, in case the session is unresponsive
- `PUPPETEER_MAX_CONCURRENT`: Maximum concurrent browser sessions (default `4`)
- `PUPPETEER_SESSION_TYPES`: Comma-separated session types to run (default `browsing,vip,frustration,homepage,short,taxonomy`)
- `PUPPETEER_LOOP`: `infinite` (default) or `single` for one pass
- `PUPPETEER_DEBUG`: Set to `true` for verbose logging

### Nginx/Service Proxy Configuration Variables

These variables control the upstream configuration for the ads services in the Nginx (service-proxy) container, enabling A/B testing and traffic splitting between the Java and Python ads services.

> [!IMPORTANT]
> When `ADS_B_PERCENT` is greater than zero, the `ADS_B_UPSTREAM` endpoint must be reachable. Otherwise, the service-proxy will crash and restart. Uncomment the `ads-python` section in `docker-compose.yml` to enable the service.

- `ADS_A_UPSTREAM`: Host and port for the primary (A) ads service (default: `ads:3030`)
- `ADS_B_UPSTREAM`: Host and port for the secondary (B) ads service (default: `ads-python:3030`)
- `ADS_B_PERCENT`: Percentage of traffic to route to the B (Python) ads service (default: `0`). The remainder goes to the A (Java) ads service.
  - Set to a value between `0` and `100` to control the split.

> [!IMPORTANT]
> When `ENABLE_SSL` is set to `true`, the `service-proxy` container looks for a certificate and key at `/etc/nginx/certs/cert.pem` and `/etc/nginx/certs/key.pem`. If they aren't already mounted there, it tries to download them from GCP instance metadata. Otherwise, the service-proxy exits with an error on startup.

- `ENABLE_SSL`: Enables HTTPS on the service-proxy container, listening on port `443` (default: `true` in the shipped Docker Compose files and Kubernetes manifests). Only the exact value `true` enables it; any other value, including an empty value, is treated as disabled. See [SSL/TLS on the service proxy](#ssltls-on-the-service-proxy).

## SSL/TLS on the service proxy

SSL is enabled by default. The shipped `docker-compose.yml`, `docker-compose.dev.yml`, and Kubernetes manifests set `ENABLE_SSL` to `true`, so the service-proxy terminates TLS on port `443` in addition to serving HTTP on port `80` inside the Docker or Kubernetes network.

This matters because some labs expose Storedog through Instruqt's external ingress (`*.instruqt.io`), which is unauthenticated and does not terminate HTTPS on Storedog's behalf. Labs reached through Instruqt's learner proxy (`*.env.play.instruqt.com`) get HTTPS from Instruqt, but can still use the default.

Situations where a lab typically needs this:
- Datadog Synthetic browser tests, which need a valid HTTPS URL to run reliably against the lab
- Demonstrating browser features that require a secure context (for example, Service Workers or WebAuthn)
- A lab where an external service needs a stable public URL to call back into Storedog (for example, webhooks), rather than Instruqt's session-scoped learner proxy

Internal service-to-service traffic (`NEXT_PUBLIC_FRONTEND_API_ROUTE`, Puppeteer's `STOREDOG_URL`, both defaulting to `http://service-proxy:80`) is unaffected by `ENABLE_SSL`, since `listen 80;` always stays present in the generated config regardless of this setting. No other service's configuration needs to change.

> [!IMPORTANT]
> When `ENABLE_SSL=true`, the service-proxy must find a certificate and key. It checks `/etc/nginx/certs/cert.pem` and `/etc/nginx/certs/key.pem` first, then tries to download them from GCP instance metadata. If neither source has them, the service-proxy exits with an error on startup. It does not fall back to HTTP. Provide a certificate, run on an Instruqt VM that provisions one, or disable SSL.

### Which setup do I need?

1. **Local development with Docker Compose:** disable SSL and publish port `80`. Copy `.env.template` to `.env`, uncomment `ENABLE_SSL=false`, and uncomment the `'80:80'` mapping in the compose file.
1. **Local development with Kubernetes (for example, kind or minikube):** disable SSL. Run `export ENABLE_SSL=false` before you apply the manifests. Don't edit the manifest files.
1. **Local TLS testing with your own certificate:** keep SSL enabled and mount the certificate and key. See [Use your own certificate](#use-your-own-certificate).
1. **Instruqt lab with external ingress (`https://*.instruqt.io`):** keep SSL enabled and provision a certificate in the track's `config.yml`. See [Instruqt lab setup](#instruqt-lab-setup).
1. **Instruqt lab reached only through the learner proxy:** either provision a certificate, or disable SSL because Instruqt already terminates HTTPS.

### Instruqt lab setup

Add `provision_ssl_certificate: true` to the virtual machine that runs the service-proxy in the track's `config.yml`. Instruqt then exposes the certificate through GCP instance metadata, and the service-proxy downloads it on startup. For more information, see the [Instruqt SSL certificates documentation](https://docs.instruqt.com/sandboxes/hosts/ssl-certificates).

```yaml
version: "3"
virtualmachines:
  - name: storedog-host
    image: ubuntu-2204
    machine_type: n2-standard-4
    shell: /bin/bash
    allow_external_ingress:
      - https
    provision_ssl_certificate: true
```

- Set `provision_ssl_certificate: true` on the VM that runs the service-proxy. For Docker Compose, that is the VM running `docker compose`. For Kubernetes, that is the node where the `service-proxy` pod is scheduled.
- Include `https` in `allow_external_ingress` so learners can reach port `443` through the external ingress URL.
- In a split control-plane/worker Kubernetes topology, enable the certificate on the worker node exposed through external ingress.

### Docker Compose

The `service-proxy` service already publishes port `443` and sets `ENABLE_SSL=${ENABLE_SSL:-true}`. The `'80:80'` mapping is commented out because only outside traffic needs it, such as `http://localhost` in local testing:

```yaml
service-proxy:
  ports:
    # - '80:80'
    - '443:443'
  environment:
    - ENABLE_SSL=${ENABLE_SSL:-true}
```

To disable SSL, set `ENABLE_SSL=false` in your `.env` file (uncomment the line in `.env.template`) or in your shell:

```bash
ENABLE_SSL=false docker compose -f docker-compose.dev.yml up -d
```

#### Use your own certificate

To test TLS locally, keep SSL enabled and add a volume to the `service-proxy` service. Place your certificate and key at `./certs/cert.pem` and `./certs/key.pem` before starting. Then visit `https://localhost`.

```yaml
service-proxy:
  volumes:
    - ./certs:/etc/nginx/certs:ro
```

### Kubernetes

The `k8s-manifests/storedog-app/deployments/nginx.yaml` manifest sets `ENABLE_SSL` to `${ENABLE_SSL}`, which `envsubst` fills in from your shell. Export it before you apply the manifests. The default is `true`:

```bash
export ENABLE_SSL=${ENABLE_SSL:-true}
```

To disable SSL for a local cluster, export `false` instead:

```bash
export ENABLE_SSL=false
```

> [!IMPORTANT]
> If `ENABLE_SSL` is unset when you run `envsubst`, the `service-proxy` pod gets an empty value and starts with SSL disabled, with no error. Always export it. See the [Kubernetes README](./k8s-manifests/README.md#ssltls-on-the-service-proxy) for the full deployment steps.

With SSL enabled, the pod downloads its certificate from GCP instance metadata, so it needs no certificate volume on Instruqt. The reference file [`services/nginx/k8s-manifests/nginx-ssl.yaml`](./services/nginx/k8s-manifests/nginx-ssl.yaml) is kept identical to the deployed `nginx.yaml`.

## Optional features

There are several features that can be enabled by setting environment variables and feature flags.

### A/B Testing Ads services

Run two Ads services and split traffic between them. The amount of traffic sent to each service is set with a percent value.

This requires running a second Ads service in addition to the default Java Ads service and setting environment variables in the `service-proxy` service. The Python Ads service is typically used as the secondary service.

1. Set an environment variable for the Python Ads service version.

    ```bash
    export DD_VERSION_ADS_PYTHON=1.0.0
    ```

1. These environment variables need to be set for the `service-proxy` service.

    - `ADS_A_UPSTREAM`: Host and port for the primary (A) ads service (default: `ads:3030`)
    - `ADS_B_UPSTREAM`: Host and port for the secondary (B) ads service (default: `ads-python:3030`)
    - `ADS_B_PERCENT`: Percentage of traffic to route to the B (Python) ads service (default: `0`). The remainder goes to the A ads (Java) service.
      - Set a value between `0` and `100` to control the split.

**How to use**

#### Docker Compose
1. Add a second Ads service to the `docker-compose.yml`

    ```yaml
      # OPTIONAL: Advertisement service (Python)
      ads-python:
        image: ghcr.io/datadog/storedog/ads-python:${STOREDOG_IMAGE_VERSION:-latest}
        build: # Only used if building from source in development
          context: ./services/ads/python
        command: ddtrace-run flask run --port=3030 --host=0.0.0.0
        depends_on:
          postgres:
            condition: service_healthy
          dd-agent:
            condition: service_started
        environment:
          - POSTGRES_PASSWORD=${POSTGRES_PASSWORD:-postgres}
          - POSTGRES_USER=${POSTGRES_USER:-postgres}
          - POSTGRES_HOST=postgres
          - DD_AGENT_HOST=dd-agent
          - DD_ENV=${DD_ENV:-production}
          - DD_SERVICE=store-ads-python
          - DD_VERSION=${DD_VERSION_ADS_PYTHON:-1.0.0}
          - DD_PROFILING_ENABLED=true
          - DD_PROFILING_TIMELINE_ENABLED=true
          - DD_PROFILING_ALLOCATION_ENABLED=true
        volumes: # Only used in development
          - ./services/ads/python:/app
        networks:
          - storedog-network
        labels:
          com.datadoghq.ad.logs: '[{"source": "python"}]'
    ```

1. Add these environment variables to the `service-proxy` service in the `docker-compose.yml` file:

    ```yaml
    environment:
      - ADS_A_UPSTREAM=${ADS_A_UPSTREAM:-ads:3030}
      - ADS_B_UPSTREAM=${ADS_B_UPSTREAM:-ads-python:3030}
      - ADS_B_PERCENT=${ADS_B_PERCENT:-0}
    ```

1. Start the app via `docker compose up -d`

#### Kubernetes

A Kubernetes manifest for the Python Ads service is available in the `services/ads/k8s-manifests/` directory.

1. Add the `ads-python.yaml` file to the `k8s-manifests/storedog-app/deployments/` directory.

1. Add the following environment variables to the `nginx.yaml` file and adjust as needed:

    ```yaml
    # A/B testing ads services
    - name: ADS_A_UPSTREAM
      value: "ads:3030"
    - name: ADS_B_UPSTREAM
      value: "ads-python:3030"
    - name: ADS_B_PERCENT
      value: "50"
    ```

1. Follow the instructions in the [Kubernetes README](./k8s-manifests/README.md) to run Storedog in Kubernetes.

1. If the Storedog is already running, apply the manifests to the cluster:

    ```bash
    envsubst < k8s-manifests/storedog-app/deployments/ads-python.yaml | kubectl apply -n storedog -f -
    envsubst < k8s-manifests/storedog-app/deployments/nginx.yaml | kubectl apply -n storedog -f -
    ```

> [!IMPORTANT]
> Be sure to set the `DD_VERSION_ADS_PYTHON` environment variable so that it will be applied to the file by `envsubst`.

### Feature flags

Some capabilities are hidden behind feature flags, which can be controlled via `services/frontend/featureFlags.config.json`. 

> [!NOTE]
> Feature flags are available by default when running the application in development mode. If running in production, you'll need update the file and mount it into the frontend service container in the `docker-compose.yml` file.
>
> ```yaml
> volumes:
>   - ./services/frontend/featureFlags.config.json:/app/featureFlags.config.json
> ```

#### dbm 

Enables a product ticker on the homepage with a long-running query to demonstrate DBM. 

**How to use**:
1. First, set up the DBM service as described in the [DBM README](./services/dbm/README.md)
1. Start the app via `docker compose up`
1. Set the `dbm` feature flag to true
1. Visit http://localhost and reload the home page a few times
1. The ticker will appear after 5 seconds and will subsequently update every 5 seconds with a new product and amount ordered

You can modify the ticker functionality in `services/frontend/components/common/NavBar.tsx`.

#### error-tracking 

Introduces an exception in the Ads services to demonstrate Error Tracking by setting a header in to a value that is not expected by the Ads service.

**How to use**:
1. Start the app via `docker compose up`
1. Set the `error-tracking` feature flag to true
1. Visit http://localhost and reload the home page a few times
1. You should start seeing 500s being generated in the logs, in addition to the banner ads not loading on the homepage

Modify this functionality in `services/frontend/components/common/Ad/Ad.tsx` and respective Ads service being used.

#### api-errors

This introduces random errors that occur in the frontend service's `/api` routes.

**How to use**:
1. Start the app via `docker compose up`
1. Set the `api-errors` feature flag to true
1. Visit http://localhost and reload the home page a few times, footer links will randomly return 400s and 500s.

Modify this functionality in `services/frontend/pages/api/*`.

#### product-card-frustration

This will swap out the product card component with a version that doesn't have the thumbnails linked to the product page. When paired with the Puppeteer service, this can be used to demonstrate Frustration Signals in RUM.

**How to use**:
1. Start the app via `docker compose up`
1. Set the `product-card-frustration` feature flag to true
1. Visit http://localhost/products and try clicking on the product thumbnails to see the frustration signal in action.

Modify this functionality in `services/frontend/components/Product/ProductCard.tsx` and `services/frontend/components/Product/ProductCard-v2.tsx`.

## Admin notes

Storedog is a demo app that runs in short-lived lab environments. These defaults keep it from exposing an admin login or predictable secrets to the internet. Read this section before you add content, scale the backend, or change the proxy.

### Backend security settings

| Variable | Default | What it does |
|----------|---------|--------------|
| `DISABLE_ADMIN_LOGIN` | `true` | Rejects the Spree admin account on the login form and the OAuth token endpoint. Set to `false` to add or change content, then set it back to `true`. |
| `SECRET_KEY_BASE` | Random on each backend start | Signs and encrypts session cookies, Devise tokens, and signed image URLs. Nobody needs to know it. Set it explicitly only when you run more than one backend replica. |
| `SIDEKIQ_PASSWORD` | Random on each backend start | Password for the Sidekiq web UI at `/sidekiq`. Set it only if you use the UI. |

A new random `SECRET_KEY_BASE` signs out existing sessions after a backend restart. Learners don't notice this because the storefront uses OAuth tokens.

#### Turn on admin login

1. Set `DISABLE_ADMIN_LOGIN=false`.
   - **Docker Compose:** set it in `.env`, then run `docker compose up -d backend`.
   - **Kubernetes:** run `kubectl set env deploy/backend DISABLE_ADMIN_LOGIN=false -n storedog`.
1. Reach the backend directly. The proxy blocks the admin UI (see below). For Kubernetes, run `kubectl port-forward -n storedog svc/backend 4000:4000`, then open `http://localhost:4000/admin`.
1. Set `DISABLE_ADMIN_LOGIN=true` again when you finish.

### Network exposure

- The `service-proxy` (nginx) returns 404 for `/services/backend/admin` and `/services/backend/sidekiq`.
- Docker Compose and Kubernetes publish only port 443 on the host. On Kubernetes, `service-proxy` uses `hostPort: 443` instead of `hostNetwork`, so other pod ports stay private.
- Other pods reach nginx on port 80 through the `service-proxy` Service.
- The nginx status endpoint on port 81 accepts only loopback and private network addresses.
- Postgres and Redis are not published outside the cluster or the Docker network.

### Postgres password

Setup scripts generate a random Postgres password. See [Setup script guidance (Docker)](#setup-script-guidance-docker) and the [Kubernetes setup script guidance](k8s-manifests/README.md#setup-script-guidance).

### Image version requirement

The nginx changes and the backend settings above are part of the container images. They need Storedog 1.6.0 or later. Earlier images ignore `DISABLE_ADMIN_LOGIN` and use the old defaults.

## Image publication

Images are stored in GHCR. On PR merges, only the affected services will be pushed to GHCR, using the `latest` tag. For example, if you only made changes to the `backend` service, then only the `backend` Github workflow will trigger and publish `ghcr.io/datadog/storedog/backend:latest`. 

All images are multi-arch (`linux/amd64` and `linux/arm64`) except `puppeteer`, which is `linux/amd64` only. Its base image, `ghcr.io/puppeteer/puppeteer`, has no arm64 build because Chrome for Testing has no Linux arm64 build. On Apple Silicon and other arm64 hosts, Docker runs it under emulation, which is why `docker-compose.yml` sets `platform: linux/amd64` for it. On arm64 Kubernetes nodes, the `puppeteer` pod needs emulation (`qemu-user-static` and `binfmt_misc`) to run.

Separately, we tag and publish *all* images when a new release is created with the corresponding release tag e.g. `ghcr.io/datadog/storedog/backend:1.0.1`. New releases are made on an ad-hoc basis, depending on the recent features that are added.

## Breakdown of services

All of the services in the Storedog application are Dockerized and run in containers. See the [docker-compose.yml](./docker-compose.yml) file for the full list of services and how they are connected. You'll also find specific Datadog configurations, volume mounts, and environment variables for each service in there.

Below is a breakdown of services and some instructions on how to use them.

### Ads

There are two advertisement services, the default service is built in Java and there is another option available in Python. These services do the same thing, have the same endpoints, run on the same port (`3030`), and have the same failure modes. These ads are served through the `Ads.tsx` component in the frontend service.

To switch between the Java and Python services, see the instructions in the [Ads service README](./services/ads/README.md).

### Backend

The backend service is where all of the product and order data is managed. It is built using the Spree e-commerce framework, which is a Ruby on Rails application.

It's accessible at `http://localhost:4000`, but there's nothing at that path since we run the service as a headless API. The admin interface is available at `http://localhost:4000/admin`. Login with the following credentials to access the admin interface if you would like to add products or manage orders:

```
Username: admin@storedog.com
Password: password
```

> [!IMPORTANT]
> Admin login is disabled by default, and the proxy blocks the admin UI. See [Admin notes](#admin-notes) to turn it on.

If you make any changes to the backend service, you will need to rebuild the Docker image to ensure new images uploaded are saved. You'll also need to create a restore point to ensure the new images are available in the database. 

#### Database rebuild

To create a new `.sql` restore file, run the following command while the application is running.

```sh
sh ./scripts/backup-db.sh
```

This will create a new `restore.sql` file in the `services/postgres/db/` directory and get it set up with all of necessary SQL statements to prepare the database for Datadog monitoring. When done running, you'll want to rebuild the Postgres database image with the new restore point. 

#### Worker

The Spree application has a worker process (Sidekiq) that runs in the background. It runs from the same image as the backend with `WORKER=true`, which selects the worker-specific Datadog tracer configuration in `services/backend/config/initializers/datadog-tracer.rb`.

### Discounts

The discounts service is a Python service that provides an API for serving discount codes to the frontend that can be used to apply discounts to orders. The discounts are stored in a Postgres database and are served through the `Discounts.tsx` component in the frontend service.

Currently, when applying a successful discount code, we it will automatically apply a "Free shipping" discount that exists in the backend service. This is to demonstrate the discount functionality in the frontend, but is a bit of a hack.

### Frontend

The frontend service is a Next.js application that serves the homepage and product pages. It is accessible at `http://localhost`.

In the shipped `docker-compose.yml` file, the frontend service is set to run in development mode, which means it will automatically reload when you make changes to the code. If you want to run the frontend service in production mode, you can do so by changing the `command` in the `frontend` service in the `docker-compose.yml` file to `npm run build && npm run start`.

### Postgres

The Postgres service is a Postgres database that stores the product catalog and order data, as well as the discount data for the discounts service.

There's information under the [Backend](#backend) section on how to rebuild the Postgres database image with a new restore point.

The Postgres service also has logging set up to write to a JSON file and a fairly quick log rotation, which get saved in a Docker volume. 

### nginx

The nginx service is a reverse proxy that handles requests for both the frontend and backend API services. It is accessible at `http://localhost`.

When viewing information about the application in Datadog, you'll see it referenced as `service-proxy`.

### DBM

The DBM service is an optional Python service that runs a long-running query to demonstrate Database Monitoring. See [the DBM service's README](./services/dbm/README.md) for details on how to run this service.

### Puppeteer

The Puppeteer service is a Node.js service that runs a headless browser to generate RUM data for the frontend.

It's a pre-built image that has sessions defined to run on the application, found in `services/puppeteer/scripts/puppeteer.js` but you can use Docker volume mounts to bring in your own customized sessions.

```sh
# add this to puppeteer service definition in a Docker Compose file
volumes:
  - ./services/puppeteer/scripts/puppeteer.js:/home/pptruser/puppeteer.js
```

## Contributing

While we don't accept contributions to the Storedog project from members outside of Datadog, we encourage you to fork the project and make it your own! 

