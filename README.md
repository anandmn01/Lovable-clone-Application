# Lovable Clone — Distributed AI App Builder

An end-to-end distributed **AI Full-Stack App Builder** (Lovable-style studio) built with **Spring Boot 4 microservices**, **Spring AI (Google Gemini)**, **Apache Kafka**, **MinIO (S3)**, **PostgreSQL (`pgvector`)**, **Redis**, **React + Vite + Tailwind CSS v4**, and **Kubernetes (GKE)** with live per-project preview pods.

---

## Live Deployment & Navigation Guide

The platform is deployed on **Google Kubernetes Engine (GKE)** in `asia-south1-a` behind `ingress-nginx` and automated **Let's Encrypt** TLS (`cert-manager`).

> **Note on Cluster Availability:** To preserve GCP free-trial credits, the GKE node pool (`lovable-cluster`) may be scaled to `0` nodes when idle. If a URL returns a timeout/502, resize the node pool back up using the [GKE Cluster Management](#gke-cluster-management-cost-control) commands below.

### Deployed URLs

| Surface | URL | Protocol | Purpose |
| :--- | :--- | :--- | :--- |
| **Lovable Studio UI** | [`https://anand-kumar.in`](https://anand-kumar.in) | HTTPS (TLS) | Main web IDE (Auth, Projects, AI Builder Chat, Code Explorer, In-Browser Preview) |
| **Studio Alias (`www`)** | [`https://www.anand-kumar.in`](https://www.anand-kumar.in) | HTTPS (TLS) | Redirects/serves the Studio UI (`http://` automatically redirects `308` -> `https://`) |
| **API Gateway** | [`https://api.anand-kumar.in`](https://api.anand-kumar.in) | HTTPS (TLS) | Public gateway routing `/api/v1/**` across backend microservices |
| **Live App Previews** | `http://project-<id>.previews.anand-kumar.in` | HTTP | Dynamic live Vite dev server preview per deployed project (e.g. [`http://project-1.previews.anand-kumar.in`](http://project-1.previews.anand-kumar.in)) |

### Quick Walkthrough on the Live App

1. **Open the Studio:** Visit [`https://anand-kumar.in`](https://anand-kumar.in).
2. **Sign Up / Sign In:** Switch to **Create Account** (or **Sign In** with an existing account) via `account-service`.
3. **Create a Project:** Enter a **New project name...** and click **Create** (for example, `sudoku-app`) or describe an app directly from the dashboard to open its workspace.
4. **Generate Code with AI:** Enter a prompt in the **AI Builder Stream** panel on the left (powered by `intelligence-service` + Gemini `gemini-3.5-flash-lite` over SSE). Generated files appear in real time, persist to **MinIO** via Kafka sagas, and show in the **Code** explorer.
5. **Instant In-Browser Preview:** Toggle **Preview** in the workspace header to test the React/TypeScript/Tailwind app directly in the browser sandbox (`@babel/standalone`).
6. **Deploy to a Live K8s Pod:** Click **Deploy** in the top-right header. `workspace-service` claims a warm runner pod in the `lovable-previews` namespace, syncs MinIO files, sets up Vite + Tailwind CSS v4 + daisyUI, starts the dev server, registers the route in Redis, and reveals the **Live K8s Preview** banner (`http://project-<id>.previews.anand-kumar.in`).

> **Why do `*.previews.anand-kumar.in` links use `http://`?**
> `cert-manager` uses HTTP-01 validation for [`anand-kumar.in`](https://anand-kumar.in), `www.anand-kumar.in`, and `api.anand-kumar.in` (`lovable-main-ingress`), which cannot issue wildcard `*.previews` certificates. Therefore [`k8s/infra/ingress.yaml`](k8s/infra/ingress.yaml) separates `lovable-previews-ingress` over HTTP with SSL redirect disabled so dynamic `project-<id>.previews.anand-kumar.in` subdomains load cleanly on all browsers.

---

## Architecture Overview

```mermaid
flowchart LR
    User["User Browser"] -->|"HTTPS (anand-kumar.in)"| Ingress["ingress-nginx + cert-manager"]
    User -->|"HTTP (project-id.previews)"| Ingress

    Ingress -->|"Studio UI + /api proxy"| Frontend["lovable-frontend (Nginx + React)"]
    Ingress -->|"API / SSE"| Gateway["api-gateway (:8080)"]
    Frontend -->|"/api/"| Gateway
    Ingress -->|"Wildcard previews"| Proxy["lovable-me-proxy (:80 / :8090)"]

    Gateway --> Account["account-service (:9050)"]
    Gateway --> Workspace["workspace-service (:9020)"]
    Gateway --> Intelligence["intelligence-service (:9030)"]

    Intelligence -->|"Gemini SSE"| Gemini["Google Gemini API"]
    Intelligence <-->|"File Store Saga"| Kafka["Apache Kafka"]
    Kafka <--> Workspace

    Account --> PG["PostgreSQL + pgvector (:5432)"]
    Workspace --> PG
    Intelligence --> PG

    Workspace <--> MinIO["MinIO S3 (:9000)"]
    Workspace -->|"Route Mapping"| Redis["Redis (:6379)"]
    Proxy -->|"Lookup Upstream"| Redis
    Proxy -->|"Proxy Port 5173"| Runner["runner-pool (lovable-previews NS)"]
    MinIO -->|"Sync Starter & Code"| Runner
```

### Services & Modules

| Module / Service | Port | Responsibility |
| :--- | :--- | :--- |
| [`frontend-ui`](frontend-ui/package.json) | `5173` (dev) / `80` (GKE) | React 18, TypeScript, Vite 6, Tailwind v4 Studio UI + in-browser sandbox preview + Nginx API proxy |
| [`api-gateway`](api-gateway/pom.xml) | `8080` | Request routing, JWT validation, and CORS configuration |
| [`account-service`](account-service/pom.xml) | `9050` (`/account`) | User registration/login, plans, and billing (`account_db`) |
| [`workspace-service`](workspace-service/pom.xml) | `9020` (`/workspace`) | Projects, members, MinIO file storage, starter template seeding, and K8s preview orchestration (`workspace_db`) |
| [`intelligence-service`](intelligence-service/pom.xml) | `9030` (`/intelligence`) | Spring AI Gemini streaming generation, chat history, usage logs, and Kafka file-save sagas (`intelligence_db`) |
| [`config-service`](config-service/pom.xml) | `8888` | Spring Cloud Config Server reading from [`lovable-app-config`](https://github.com/anandmn01/lovable-app-config) |
| [`discovery-service`](discovery-service/pom.xml) | `8761` | Netflix Eureka service registry (used in local Docker Compose; disabled in `k8s` profile) |
| [`common-lib`](common-lib/pom.xml) | — | Shared DTOs, enums, Kafka event contracts, JWT auth filter, and error handlers |
| [`lovable-me-proxy`](k8s/proxy/proxy-deployment.yaml) | `8090` (local) / `80` (GKE) | Reverse proxy resolving `project-<id>.previews.*` to live preview pods via Redis |

---

## Tech Stack

- **Backend:** Java 21, Spring Boot `4.0.3`, Spring Cloud `2025.1.0`, Spring AI `2.0.4` (`spring-ai-starter-model-google-genai`)
- **Frontend:** React `18.3`, TypeScript `5.7`, Vite `6.1`, Tailwind CSS `4.0`, Lucide Icons, `@babel/standalone`
- **Data & Messaging:** PostgreSQL (`pgvector/pgvector:pg16`), Apache Kafka (`confluentinc/confluent-local:7.5.0`), MinIO-compatible S3 (`pgsty/silo` + `pgsty/mc`), Redis (`redis:7-alpine`)
- **Cloud & DevOps:** Docker Compose, GKE (`lovable-cluster`), Artifact Registry (`asia-south1`), `ingress-nginx` (`v1.15.1`), `cert-manager` (`letsencrypt-prod`)

---

## Local Development (Docker Compose + Vite)

### Prerequisites

- Docker Desktop
- Java 21 + Maven (or each service's `./mvnw` wrapper)
- Node.js 20+ & npm (for `frontend-ui`)
- A Google Gemini API key

### 1. Configure Environment Variables

Copy [`.env.example`](.env.example) to `.env` in the repository root and fill in your credentials (`AI_API_KEY`, `JWT_SECRET`, `POSTGRES_PASSWORD` / service DB passwords, `MINIO_ROOT_USER` / `MINIO_ROOT_PASSWORD`, and `GIT_USERNAME` / `GIT_PASSWORD` for private config repos):

```powershell
Copy-Item .env.example .env
```

### 2. Build Shared Library & Service JARs

Install `common-lib` first, then package the Spring Boot services (skipping Jib image pushes locally):

```powershell
foreach ($svc in @("common-lib","discovery-service","config-service","account-service","workspace-service","intelligence-service","api-gateway")) {
  Push-Location $svc
  .\mvnw.cmd clean install -DskipTests -Djib.skip=true
  Pop-Location
}
```

### 3. Start Backend & Infrastructure Containers

```powershell
docker compose --profile apps up -d --build
```

Local infrastructure endpoints exposed by [`docker-compose.yml`](docker-compose.yml):
- **API Gateway:** `http://localhost:8080`
- **Eureka Dashboard:** `http://localhost:8761`
- **MinIO API / Console:** `http://localhost:9000` / `http://localhost:19001`
- **Preview Proxy:** `http://localhost:8090`

### 4. Start the Frontend UI

```powershell
cd frontend-ui
npm install
npm run dev
```

Open [`http://localhost:5173`](http://localhost:5173) — Vite automatically proxies `/api` requests to `http://localhost:8080`.

---

## Kubernetes (GKE) Notes

### Repository Layout (`k8s/`)

- [`k8s/infra/namespaces.yaml`](k8s/infra/namespaces.yaml) — `lovable-core` & `lovable-previews` namespaces (with Pod Security labels for preview runners)
- [`k8s/infra/ingress.yaml`](k8s/infra/ingress.yaml) — `lovable-main-ingress` (HTTPS + TLS) & `lovable-previews-ingress` (HTTP wildcard previews)
- [`k8s/infra/cert-issuer.yaml`](k8s/infra/cert-issuer.yaml) — Let's Encrypt `ClusterIssuer` (`letsencrypt-prod`)
- [`k8s/infra/runner-pool.yaml`](k8s/infra/runner-pool.yaml) — Warm preview pods (`node:20-alpine` + `pgsty/mc`) synced from MinIO
- [`k8s/.env.example`](k8s/.env.example) — Reference template for Kubernetes runtime secrets

### GKE Cluster Management (Cost Control)

Pause compute nodes when idle (stops node VM billing while preserving static configuration and DNS):

```powershell
gcloud container clusters resize lovable-cluster --node-pool=default-pool --num-nodes=0 --zone=asia-south1-a --quiet
```

Resume the cluster when testing or demoing:

```powershell
gcloud container clusters resize lovable-cluster --node-pool=default-pool --num-nodes=1 --zone=asia-south1-a --quiet
```
