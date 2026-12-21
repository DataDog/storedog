# Storedog Kubernetes Deployment

This directory contains all the Kubernetes manifests for deploying the Storedog application.

## Directory Structure

The manifests are split into logical groups and subdirectories as follows:

```
k8s-manifests/
├── cluster-setup/
│   ├── provisioner/
│   └── storage/
├── datadog/
└── storedog-app/
    ├── configmaps/
    ├── deployments/
    └── statefulsets/
```

- **`cluster-setup/`**: Manifests for cluster-wide components (storage and provisioner).
- **`datadog/`**: Datadog agent manifest for observability.
- **`storedog-app/`**: All manifests for the Storedog application, organized by resource type (configmaps, deployments, statefulsets).

## Setup Script Guidance

When a setup script (for example, an Instruqt `setup-control-plane` script) deploys Storedog, follow these rules for the database passwords:

- Generate each password (`POSTGRES_PASSWORD` and `DATADOG_DB_PASSWORD`) with `openssl rand -hex 16` and stop the script if a value is empty.
- Store `DATADOG_DB_PASSWORD` in two Secrets, because the Postgres pod and the node Agent run in different namespaces and can't read each other's Secrets:
  - `storedog-secrets` in the `storedog` namespace (keys `POSTGRES_PASSWORD` and `DATADOG_DB_PASSWORD`), read by the Postgres pod.
  - `datadog-secret` in the Agent's namespace (key `datadog-db-password`), read by the node Agent. If the Agent's setup already created `datadog-secret`, add the key to it. Without it, the node Agent pods fail to start.
- Create `storedog-secrets` after you create the `storedog` namespace and before you apply the `statefulsets/` and `deployments/` manifests.
- Create or update `datadog-secret` before you apply `datadog/datadog-agent.yaml`.
- Don't add a Secret manifest to `storedog-app/`. The apply loop would overwrite the generated Secret.

```bash
POSTGRES_PASSWORD=$(openssl rand -hex 16)
DATADOG_DB_PASSWORD=$(openssl rand -hex 16)
if [ -z "$POSTGRES_PASSWORD" ] || [ -z "$DATADOG_DB_PASSWORD" ]; then
  echo "Could not generate the database passwords" >&2
  exit 1
fi
kubectl create secret generic storedog-secrets \
  --from-literal=POSTGRES_PASSWORD="${POSTGRES_PASSWORD}" \
  --from-literal=DATADOG_DB_PASSWORD="${DATADOG_DB_PASSWORD}" \
  -n storedog
# Run this in the Agent's namespace (default shown) when datadog-secret already has the API and app keys
kubectl patch secret datadog-secret --type merge \
  -p "{\"stringData\":{\"datadog-db-password\":\"${DATADOG_DB_PASSWORD}\"}}"
```

## Admin Login

The backend disables the Spree admin account by default (`DISABLE_ADMIN_LOGIN` defaults to `true`), so deployed labs expose no admin login. To add or change content, enable it temporarily, then turn it back on:

```bash
kubectl set env deploy/backend DISABLE_ADMIN_LOGIN=false -n storedog
kubectl set env deploy/backend DISABLE_ADMIN_LOGIN=true -n storedog
```

This setting requires a backend image built with the `disable_admin_login.rb` initializer (Storedog 1.6.0 or later).

## Cluster Prerequisites

This deployment requires a cluster-level storage provisioner to function on a non-cloud or local Kubernetes setup. The manifests are included in the `cluster-setup/` directory.

### Storage

A storage provisioner is required for the PostgreSQL and Redis `StatefulSet`s. This repository includes manifests for the **Rancher Local Path Provisioner** and a default `StorageClass` to use it.

> [!IMPORTANT]
> Skip the `cluster-setup/` manifests if your cluster already has a default `StorageClass`, for example k3s, Rancher Desktop, kind, or a managed cloud cluster. k3s and Rancher Desktop already run the Rancher Local Path Provisioner in `kube-system`: a second one with the same provisioner name (`rancher.io/local-path`) competes with it, and the `standard` `StorageClass` becomes a second default `StorageClass`. Check with `kubectl get storageclass`.

### HTTP access

The `service-proxy` (nginx) `Deployment` publishes only port 443 on the node where the pod is scheduled, using `hostPort`. Open the app at `https://<node-ip-or-hostname>` (no separate Ingress controller). Other pods, such as Puppeteer, reach nginx on port 80 through the `service-proxy` Service, so port 80 isn't open on the node.

The cluster's CNI must support `hostPort` (Flannel, Calico, Cilium, and k3s do).

On k3s-based local clusters that bundle Traefik (Rancher Desktop, k3s, k3d), Traefik already holds ports 80 and 443. The `service-proxy` pod then stays `Pending` with `didn't have free ports for the requested pod ports`. You have two options:

- Disable Traefik. In Rancher Desktop, go to **Preferences** > **Kubernetes** and clear **Enable Traefik**.
- Or remove the host port from the deployment and reach the app with a port-forward:

  ```bash
  kubectl -n storedog patch deployment service-proxy --type=json \
    -p '[{"op":"remove","path":"/spec/template/spec/containers/0/ports/1/hostPort"}]'
  kubectl port-forward -n storedog svc/service-proxy 8080:80   # then open http://localhost:8080
  ```

## Using a Local Registry

For a standard Kubernetes cluster, you'll need to set up a local registry that your cluster can access:

> [!NOTE]
> This step is only required on worker nodes because they are the ones that pull and run containers.

1. Start a local Docker registry:

```bash
docker run -d -p 5000:5000 --restart=always --name registry registry:2
```

2. Configure worker nodes to trust the insecure registry:

- On each WORKER node only (not needed on control plane), add the following to `/etc/docker/daemon.json`:

```json
{
   "insecure-registries": ["localhost:5000"]
}
```

- Restart Docker on each WORKER node:

```bash
sudo systemctl restart docker
```

3. Build and push **ALL** images to local registry:

```bash
REGISTRY_URL=localhost:5000; find ./services -name Dockerfile | while read dockerfile; do context_dir=$(dirname "$dockerfile"); image_name=$(echo "$context_dir" | sed 's|^\./services/||; s|/|-|g'); full_tag="${REGISTRY_URL}/${image_name}:latest"; echo "Building $full_tag from $context_dir"; docker build -t "$full_tag" "$context_dir" && docker push "$full_tag"; done
```

> [!IMPORTANT]
> Building and pushing containers to the local registry needs to be done on the worker node.

4. You may want to rebuild one service while testing. It helps to export the `REGISTRY_URL` so you don't need to keep setting it.

```bash
export REGISTRY_URL=localhost:5000
```

```bash
SERVICE_NAME=discounts
docker build -t ${REGISTRY_URL}/${SERVICE_NAME}:latest ./services/${SERVICE_NAME} && docker push ${REGISTRY_URL}/${SERVICE_NAME}:latest
```

## Prerequisites

Before deploying, ensure you have the following tools installed:

- **kubectl** (v1.20+ recommended): For interacting with your Kubernetes cluster.
- **helm** (v3+): For installing the Datadog Operator.
- **docker**: For building and pushing container images.
- **envsubst**: For substituting environment variables in manifest files.

You should also have access to a running Kubernetes cluster (local or cloud) and sufficient permissions to create namespaces, deployments, and cluster-wide resources.

## Environment Variables Reference

The deployment process uses several environment variables to template image locations, tags, and configuration. Below is a summary:

| Variable                      | Description                                 | Example                        |
|-------------------------------|---------------------------------------------|---------------------------------|
| `REGISTRY_URL`                | Container registry base URL                 | `localhost:5000`               |
| `SD_TAG`                      | Storedog image tag/version                  | `latest`                       |
| `DD_ENV`                      | Datadog environment                         | `storedog-k8s`                 |
| `DD_SITE`                     | [Datadog site](https://docs.datadoghq.com/getting_started/site/) of the Datadog Agent and RUM | `datadoghq.com` |
| `DD_VERSION_ADS`              | Version tag for ads service                 | `1.0.0`                        |
| `DD_VERSION_ADS_PYTHON`       | Version tag for ads Python service (optional) | `1.0.0`                        |
| `DD_VERSION_BACKEND`          | Version tag for backend & worker services   | `1.0.0`                        |
| `DD_VERSION_DISCOUNTS`        | Version tag for discounts service           | `1.0.0`                        |
| `DD_VERSION_NGINX`            | Version tag for nginx                       | `1.0.0`                        |
| `ENABLE_SSL`                  | Enables TLS on the `service-proxy` (nginx) pod. `true` or `false` | `true`           |
| `NEXT_PUBLIC_DD_VERSION_FRONTEND` | Version tag for frontend service        | `1.0.0`                        |
| `DD_API_KEY`                  | Datadog API key (for secret creation)       | `<your-datadog-api-key>`        |
| `DD_APP_KEY`                  | Datadog App key (for secret creation)       | `<your-datadog-app-key>`        |
| `DD_APPLICATION_ID`           | Datadog RUM application ID (for secret creation) | `<your-datadog-rum-application-id>` |
| `DD_CLIENT_TOKEN`             | Datadog RUM client token (for secret creation) | `<your-datadog-rum-client-token>` |

Set these variables in your shell before running the deployment commands. See the deployment steps below for usage examples.

## Deployment Steps

The Storedog manifest files use two variables to set the container registry URL and the version tag. The default is to use the localhost registry and `latest`. Set these environment variables accordingly when using a different registry location and tag version.

**Local registry**:

```bash
export REGISTRY_URL=localhost:5000
export SD_TAG=latest
```

**Hosted containers**:

```bash
export REGISTRY_URL="ghcr.io/datadog/storedog"
export SD_TAG=1.6.0
```

> [!IMPORTANT]
> `latest` and release tags from `1.6.0` on are multi-arch (amd64 and arm64). Older release tags, such as `1.5.2`, are **amd64 only**. On arm64 nodes, such as Apple Silicon Macs running Rancher Desktop, kind or minikube, use `1.6.0` or later, or `latest`. Otherwise the images run under emulation, and the frontend crashes during `next build` with `qemu: uncaught target signal 11 (Segmentation fault)`. To check an image's platforms:
>
> ```bash
> docker buildx imagetools inspect ghcr.io/datadog/storedog/frontend:${SD_TAG}
> ```
>
> The `puppeteer` image is **amd64 only** in every release, because its base image has no arm64 build. On arm64 nodes, the `fake-traffic` pod fails with `exec format error` unless the node has emulation (`qemu-user-static` and `binfmt_misc`). Run it on an amd64 node, or skip `fake-traffic`.

### Set environment variables for Storedog

```bash
export DD_ENV=storedog-k8s
export DD_SITE=${DD_SITE:-datadoghq.com}
export DD_VERSION_ADS=1.0.0
export DD_VERSION_ADS_PYTHON=1.0.0
export DD_VERSION_BACKEND=1.0.0
export DD_VERSION_DISCOUNTS=1.0.0
export DD_VERSION_NGINX=1.28.0
export NEXT_PUBLIC_DD_VERSION_FRONTEND=1.0.0
export ENABLE_SSL=${ENABLE_SSL:-true}
export STOREDOG_URL=${STOREDOG_URL:-http://service-proxy.storedog.svc.cluster.local}
```

> [!IMPORTANT]
> Always export `DD_SITE` before you run `envsubst` on `datadog/datadog-agent.yaml` and `storedog-app/configmaps/shared-config.yaml`: it sets the site that the Datadog Agent and RUM send to, for example `datadoghq.eu`. If `DD_SITE` is unset, `envsubst` writes an empty value. The Datadog Operator then uses `datadoghq.com` and RUM falls back to `datadoghq.com`, so an unset value only matters for other sites.

> [!IMPORTANT]
> Always export `ENABLE_SSL` before you run `envsubst` on `storedog-app/deployments/nginx.yaml`. If `ENABLE_SSL` is unset, `envsubst` writes an empty value and the `service-proxy` pod starts with SSL disabled and no error.

The Datadog environment variable `DD_ENV` is set in several places. Update each value as needed. The commands below use `envsubst` to update the variable values in place before applying the definition file.

* The `datadog/datadog-agent.yaml` file on line 19.
* The `storedog-app/configmaps/shared-config.yaml` file on line 22.
* The `storedog-app/statefulsets/postgres.yaml` and `redis.yaml` files, in the `tags.datadoghq.com/env` labels. These keep the Postgres and Redis integration metrics tagged with the environment.

> [!IMPORTANT]
> These values should match.

### SSL/TLS on the service-proxy

SSL is enabled by default. When `ENABLE_SSL=true`, the `service-proxy` pod needs a certificate and key. It downloads them from GCP instance metadata, which Instruqt provides when the VM has `provision_ssl_certificate: true`. If no certificate is available, the pod exits with an error and goes into `CrashLoopBackOff`. See [SSL/TLS on the service proxy](../README.md#ssltls-on-the-service-proxy) in the root README for the Instruqt `config.yml` example.

To run on a local cluster (for example, kind or minikube) that has no GCP instance metadata, disable SSL in your shell before you run the deploy commands below. You don't need to edit any manifest files:

```bash
export ENABLE_SSL=false
```

With SSL disabled, nginx serves only port 80 and the node doesn't publish it. Use a port forward to open the app:

```bash
kubectl port-forward -n storedog svc/service-proxy 8080:80
```

To test TLS on a local cluster instead, keep `ENABLE_SSL=true` and mount a certificate and key into the `service-proxy` container at `/etc/nginx/certs/cert.pem` and `/etc/nginx/certs/key.pem`.

### Create the Datadog application key

The `DatadogAgent` manifest references an `app-key` entry in `datadog-secret`, so the secret must contain one. The Agent only *uses* the application key for the Cluster Agent's External Metrics Server (Kubernetes autoscaling on Datadog metrics), which `datadog/datadog-agent.yaml` does not enable. Grant the key the least access possible:

1. In Datadog, go to **Organization Settings** > **Service Accounts** and create a service account (for example `storedog-k8s`) with the **Datadog Read Only** role. A scoped key can't exceed its owner's permissions, so the account needs a role that can query metrics. A key owned by a service account keeps working when the person who set up the lab leaves the org.
2. Open the service account, click **New Key** under **Application Keys**, and name it (for example `storedog-cluster-agent`).
3. Edit the key's scopes and select only **`timeseries_query`** (read access to metrics for the External Metrics Server). A key with no scopes selected inherits every permission of its owner, so always select at least one scope.
4. Copy the key immediately (some sites show it only once) and export it as `DD_APP_KEY`.

If you have no permission to create service accounts, create the key from **Organization Settings** > **Application Keys** with the same single scope. See [API and application keys](https://docs.datadoghq.com/account_management/api-app-keys/) for details.

#### From the command line with `pup`

[`pup`](https://github.com/DataDog/pup), the Datadog CLI, can do the same steps. These commands are for `pup` v2.7, which takes request bodies as JSON files. Run `pup users service-accounts --help` if your version differs.

1. Install `pup` and log in. `pup` doesn't request these scopes by default: creating the service account needs `service_account_write`, and giving it a role needs `user_access_manage` (without it, step 3 fails with `403 Cannot create users with given roles`):

   ```bash
   brew tap datadog-labs/pack && brew install datadog-labs/pack/pup   # or: npm install -g @datadog/pup
   export DD_SITE=datadoghq.com   # your Datadog site
   pup auth login --site "$DD_SITE" --extra-scopes service_account_write,user_access_manage
   ```

   This logs in as **you**, so your account needs the Service Account Write and User Access Manage permissions. `pup` also reads `DD_API_KEY`/`DD_APP_KEY` from the environment as a fallback, so don't export Storedog's `DD_APP_KEY` before this step.

2. Find the ID of the **Datadog Read Only** role (named `Datadog Read Only Role` in the API):

   ```bash
   ROLE_ID=$(pup users roles list --filter "Datadog Read Only" | jq -r '.data[0].id')
   ```

3. Create the service account with that role and keep its ID:

   ```bash
   cat > /tmp/storedog-sa.json <<EOF
   {"data": {"type": "users",
     "attributes": {"name": "storedog-k8s", "email": "storedog-k8s@example.com", "service_account": true},
     "relationships": {"roles": {"data": [{"type": "roles", "id": "${ROLE_ID}"}]}}}}
   EOF
   SA_ID=$(pup users service-accounts create --file /tmp/storedog-sa.json | jq -r '.data.id')
   ```

4. Create the application key with only the `timeseries_query` scope, and export it. The key value is returned only once:

   ```bash
   cat > /tmp/storedog-app-key.json <<'EOF'
   {"data": {"type": "application_keys",
     "attributes": {"name": "storedog-cluster-agent", "scopes": ["timeseries_query"]}}}
   EOF
   export DD_APP_KEY=$(pup users service-accounts app-keys create "$SA_ID" --file /tmp/storedog-app-key.json | jq -r '.data.attributes.key')
   rm /tmp/storedog-sa.json /tmp/storedog-app-key.json
   ```

5. Check the key's scopes without printing its value:

   ```bash
   pup users service-accounts app-keys list "$SA_ID" | jq '.data[] | {name: .attributes.name, scopes: .attributes.scopes}'
   ```

### Deploy the Datadog Operator

1. Install the Datadog Operator with Helm:

```bash
helm repo add datadog https://helm.datadoghq.com
helm repo update
helm install datadog-operator datadog/datadog-operator
```

2. Generate the password for the Postgres `datadog` monitoring user, then create a Kubernetes secret with your Datadog API and app keys and that password. The Agent's Postgres check reads the password from this secret, and step 4 stores the same value in `storedog-secrets` for the Postgres pod. Keep `DATADOG_DB_PASSWORD` exported in your shell until you finish step 4.

```bash
export DATADOG_DB_PASSWORD=$(openssl rand -hex 16)
kubectl create secret generic datadog-secret \
  --from-literal api-key=${DD_API_KEY} \
  --from-literal app-key=${DD_APP_KEY} \
  --from-literal datadog-db-password=${DATADOG_DB_PASSWORD}
```

3. Apply the Datadog Agent definition and use `envsubst` to substitute the environment variable in the definition file.

```bash
envsubst < k8s-manifests/datadog/datadog-agent.yaml | kubectl apply -f -
```

> [!IMPORTANT]
> The manifest reads the site from `DD_SITE`, and the Agent and RUM use US1 (`datadoghq.com`) when it's unset. If your org is on another [Datadog site](https://docs.datadoghq.com/getting_started/site/), such as `datadoghq.eu`, export `DD_SITE` before you run `envsubst` here and when you deploy Storedog (see [Non-US1 Datadog sites](#non-us1-datadog-sites)):
>
> ```bash
> export DD_SITE=datadoghq.eu
> envsubst < k8s-manifests/datadog/datadog-agent.yaml | kubectl apply -f -
> ```

### Deploy Cluster Setup and Storedog

The storedog-app definition files contain variables which need to be set before applying them to the cluster. The command below uses `envsubst` to substitute the environment variable in the definition file.

1. **Deploy Cluster Components (one-time setup per cluster):**

Install the storage provisioner, unless your cluster already has a default `StorageClass` (see [Storage](#storage)).

```bash
kubectl apply -R -f k8s-manifests/cluster-setup/
```

2. **Deploy the Storedog Application:**

The following command creates a `storedog` namespace.

```bash
kubectl create namespace storedog
```

> [!IMPORTANT]
> If you use a different namespace, be sure to change the namespace name in all commands.

3. **Create Secrets for Datadog RUM:**

The following command creates a Kubernetes secret with your Datadog RUM app id and client token keys:

```bash
kubectl create secret generic datadog-secret \
  --from-literal=dd_application_id=${DD_APPLICATION_ID} \
  --from-literal=dd_client_token=${DD_CLIENT_TOKEN} \
  -n storedog
```

4. **Create the Storedog Secret:**

The repository doesn't include a Secret manifest, so the Postgres password never lives in source control. The following commands generate random passwords and store them in the `storedog-secrets` Secret that the Postgres StatefulSet and the application deployments read. `DATADOG_DB_PASSWORD` must be the same value you stored in `datadog-secret` in step 2, so the command stops if the variable is empty.

```bash
POSTGRES_PASSWORD=$(openssl rand -hex 16)
if [ -z "$POSTGRES_PASSWORD" ] || [ -z "$DATADOG_DB_PASSWORD" ]; then
  echo "POSTGRES_PASSWORD or DATADOG_DB_PASSWORD is empty. Export DATADOG_DB_PASSWORD from step 2 first." >&2
  return 1 2>/dev/null || exit 1
fi
kubectl create secret generic storedog-secrets \
  --from-literal=POSTGRES_PASSWORD="${POSTGRES_PASSWORD}" \
  --from-literal=DATADOG_DB_PASSWORD="${DATADOG_DB_PASSWORD}" \
  -n storedog
```

5. **Deploy the Storedog Application:**

The following command deploys all application components.

```bash
for file in k8s-manifests/storedog-app/**/*.yaml; do envsubst < "$file" | kubectl apply -n storedog -f -; done
```

   - **Apply manifest changes to one service:**

      While testing, you might change one manifest file. Rather than update all at once, you can apply the change like this.

      ```bash
      envsubst < k8s-manifests/storedog-app/deployments/backend.yaml | kubectl apply -n storedog -f -
      ```

6. **Create the Puppeteer namespace:**

The following command creates a `fake-traffic` namespace.

```bash
kubectl create namespace fake-traffic
```

7. **Deploy Puppeteer:**

The Puppeteer manifest substitutes `STOREDOG_URL` with `envsubst`. Export it before you apply the manifest. The default above uses the in-cluster `service-proxy` Service in the `storedog` namespace. If the app runs in another namespace, set `STOREDOG_URL` to that namespace's cluster DNS name, for example `http://service-proxy.my-namespace.svc.cluster.local`.

In Instruqt and other labs, set `STOREDOG_URL` to the learner-facing public URL (same idea as [Puppeteer user session simulation variables](../README.md#puppeteer-user-session-simulation-variables) for Docker Compose). Session Replay needs that public URL so replay can load images and other assets the browser fetched during the session.

```bash
envsubst < k8s-manifests/fake-traffic/puppeteer.yaml | kubectl apply -f -
```

## Non-US1 Datadog sites

The manifests default to US1 (`datadoghq.com`). For another site, such as `datadoghq.eu`, export `DD_SITE` before you run `envsubst`. The Datadog Agent (`datadog/datadog-agent.yaml`) and the frontend's RUM (`NEXT_PUBLIC_DD_SITE`, through the `storedog-config` ConfigMap) both read it:

```bash
export DD_SITE=datadoghq.eu
```

Then apply the Datadog Agent and Storedog manifests as described in [Deploy the Datadog Operator](#deploy-the-datadog-operator) and [Set environment variables for Storedog](#set-environment-variables-for-storedog).

## Troubleshooting

- Pods `Evicted`, or `Pending` with an untolerated taint:

  The node is probably under disk pressure. Local VMs fill up quickly, often from Docker build cache.

  ```bash
  kubectl describe node | grep -A6 Conditions   # look for DiskPressure True
  docker system df                              # on Rancher Desktop / Docker Desktop
  docker builder prune                          # frees the build cache
  kubectl delete pods -n storedog --field-selector=status.phase=Failed
  ```

- Reset the all Storedog:

> [!NOTE]
> You only need to delete the application's namespace. The cluster components can remain installed.

```bash
kubectl delete namespace storedog
```

- Restart one service:

```bash
kubectl rollout restart deployment -n storedog ads
```

- Check pod status in the namespace:

```bash
kubectl get pods -n storedog
```

- Check pod logs:

```bash
kubectl logs <pod-name> -n storedog
```

- Check service status:

```bash
kubectl get services -n storedog
```

- Check Persistent Volume Claims:

```bash
kubectl get pvc -n storedog
```

*The status should be `Bound`.*

Check the logs for cluster components (if issues persist):

```bash
# Storage Provisioner Logs
kubectl logs -n local-path-storage -l app=local-path-provisioner
```
