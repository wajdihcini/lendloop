# LendLoop — Neighborhood Tool Lending Board

> **Borrow what you need. Lend what you don't.**

LendLoop is a privacy-first neighborhood tool-lending application built with **Next.js (App Router, TypeScript)**, **Clerk**, **Convex**, and **self-hosted n8n (Docker)**.

---

## Architecture

```mermaid
flowchart LR
    U["Neighbor Browser"] -->|"Public preview (name + category only)"| NEXT["Next.js App Router"]
    U -->|"Sign in (JWT)"| CLERK["Clerk Auth"]
    CLERK -->|"Verified JWT"| CONVEX["Convex Backend (RBAC + Data)"]
    NEXT <-->|"Realtime Queries & Mutations"| CONVEX
    CONVEX -->|"1. HMAC-SHA256 Signed Webhook"| N8N["Self-Hosted n8n (Docker)"]
    N8N -->|"2. Daily HMAC-Signed GET /api/n8n/overdue-loans"| CONVEX
    N8N -->|"3. Idempotent HMAC-Signed POST /api/n8n/reminder-status"| CONVEX
    N8N -->|"Errors never silent"| ERR["03-error-handler Workflow"]
```

---

## Features Implemented

### 1. Public Page (`/`)
- Displays **LendLoop** branding, tagline, and a `"Sign in to lend or borrow"` CTA wired to Clerk.
- Pulls available tools from `api.tools.listPublicAvailable`, returning **only `_id`, `name`, and `category`** (strict data minimization—zero owner details or PII exposed).

### 2. Authenticated Experience (`/dashboard`)
- **Browse Tools:** Filterable by category (`power_tools`, `garden`, `kitchen`, `camping`, `other`), showing availability status and `"Trusted Lender"` badges.
- **Tool Management:** Create, edit, and delete your own tool listings (`name`, `category`, `condition`, `description`).
- **Borrowing Lifecycle:** Request to borrow a tool for a date range (`YYYY-MM-DD`), approve or decline incoming requests, and mark active loans as returned.
- **Views:** `Browse Tools`, `My Listings`, `My Requests`, `Incoming Requests`, and `Admin Panel` (role-gated).
- **Bonus — Automation Visibility:** Each loan displays recent n8n automation activity (e.g., `"Overdue reminder sent · 2h ago"` or `"Notification sent (approved) · 5m ago"`).

### 3. Role-Based Access Control (Enforced in Convex)
All authorization rules are enforced server-side in [`convex/lib/auth.ts`](convex/lib/auth.ts), never solely in the UI:
- **`user`:** Can create/edit/delete only their own listings, request to borrow others' available tools, and approve/decline/return only requests on their own tools.
- **`admin`:** Can remove any listing, view all neighborhood loans (`api.loans.listAllAdmin`), and toggle `"Trusted Lender"` on any user (`api.users.setTrustedLender`).

### 4. n8n Automation Workflows (`n8n/workflows/`)
1. **`01-request-notification.json`** — Triggered by Convex (`convex/n8n.ts`) whenever a borrow request is created or changes status (`pending`, `approved`, `declined`, `returned`). Verifies HMAC-SHA256 signature & 5-minute replay window, composes a minimal notification (Slack webhook or structured mock log), and retries transient failures.
2. **`02-overdue-reminders.json`** — Runs daily at `09:00 UTC`, signs a `GET /api/n8n/overdue-loans` request to Convex, sends borrower reminders, and performs an **idempotent** signed write-back to `POST /api/n8n/reminder-status` using `idempotencyKey = overdue:<loanId>:<YYYY-MM-DD>`.
3. **`03-error-handler.json`** — Attached as the `errorWorkflow` for both workflows so failures emit structured error logs / Slack alerts and never fail silently.

---

## Local Setup

### Prerequisites
- Node.js `>= 20`
- Docker & Docker Compose
- Free [Clerk](https://clerk.com) account (with a **Convex** JWT template enabled)
- Free [Convex](https://convex.dev) account

### 1. Install dependencies & configure environment
```bash
npm install
cp .env.example .env.local
```
Generate two strong 32-byte hex secrets:
```bash
openssl rand -hex 32   # use for N8N_WEBHOOK_SECRET
openssl rand -hex 32   # use for N8N_ENCRYPTION_KEY
```
Fill in `.env.local` (and set `CLERK_JWT_ISSUER_DOMAIN`, `N8N_WEBHOOK_SECRET`, and `N8N_REQUEST_WEBHOOK_URL` in your **Convex Dashboard → Settings → Environment Variables**).

### 2. Start Convex & Next.js
```bash
# Terminal 1: Convex dev backend
npm run convex:dev

# Terminal 2: Next.js App Router
npm run dev
```

### 3. Start Self-Hosted n8n (Docker)
```bash
# Uses .env (copy .env.local or pass --env-file .env.local)
docker compose --env-file .env.local up -d
```
1. Open n8n at `http://localhost:5678`.
2. Import all 3 JSON files from `n8n/workflows/`.
3. Activate `03-error-handler`, then activate `01-request-notification` and `02-overdue-reminders`.
4. *(Tip for local Convex Cloud → local n8n)*: Expose `localhost:5678` via `ngrok` or Cloudflare Tunnel and set that HTTPS URL as `N8N_REQUEST_WEBHOOK_URL` in the Convex Dashboard.

---

## Security & Data-Minimization Decisions

| Decision | Implementation |
|---|---|
| **Server-Side RBAC** | Every authenticated query/mutation resolves the Clerk JWT (`ctx.auth.getUserIdentity()`) to a Convex `users` row and checks `requireUser`, `requireAdmin`, or `assertOwnership`. |
| **Public Data Minimization** | `api.tools.listPublicAvailable` strips `ownerId`, `ownerName`, `description`, and timestamps—public visitors only receive `_id`, `name`, and `category`. |
| **Webhook Data Minimization** | Outbound webhooks to n8n include only the fields needed to render the notification (`toolName`, dates, recipient display name/email)—never full user records or internal roles. |
| **Bidirectional HMAC-SHA256 + Replay Protection** | Both Convex → n8n and n8n → Convex sign `${timestamp}.${rawBody}` with `N8N_WEBHOOK_SECRET`, verify using constant-time comparison (`timingSafeEqual`), and reject timestamps older than 5 minutes (`300s`). |
| **Zero Secrets in Code or Workflow JSON** | All secrets live in environment variables (`$env.LENDLOOP_WEBHOOK_SECRET`, Convex Dashboard env vars). Exported n8n JSONs contain zero credentials. |
| **Idempotent Write-Backs** | `automationEvents` enforces a unique `by_idempotencyKey` index (`overdue:<loanId>:<YYYY-MM-DD>`), guaranteeing n8n retries never create duplicate reminders or audit rows. |
| **No Silent Failures** | Both Convex actions and n8n HTTP nodes retry transient failures, record `automation_error` rows in Convex, and trigger `03-error-handler`. |

---

## What I Would Change for Production

1. **Secrets & Infrastructure:** Deploy n8n on AWS ECS/Fargate behind an ALB with TLS, backed by managed PostgreSQL (RDS) instead of SQLite, and inject `N8N_WEBHOOK_SECRET` / `N8N_ENCRYPTION_KEY` via **AWS Secrets Manager** with automated key rotation (supporting dual active signing keys during rotation).
2. **Observability & Alerting:** Instrument Next.js + Convex + n8n with **Sentry** (error tracking) and **Datadog** (structured logs, webhook latency/failure-rate SLO alerts, dead-letter queue alarms).
3. **Role Provisioning via Clerk Webhooks:** Replace client-triggered `syncCurrentUser` with a signed **Clerk Svix webhook** (`user.created`, `user.updated`) so role changes (`publicMetadata.role`) propagate deterministically and cannot be raced.
4. **Rate Limiting & Abuse Prevention:** Add per-user rate limits on borrow requests and tool creation, plus IP/signature-failure alerting on Convex HTTP endpoints.
5. **Compliance / Healthcare-Adjacent Hardening:** For clinical or HIPAA-adjacent environments (like PAT workflows), eliminate PII from third-party webhook payloads altogether (send opaque `loanId`/`userId` tokens and resolve templates inside a BAA-covered notification service), enforce encryption at rest with KMS CMKs, and ship immutable audit logs to **AWS CloudTrail / S3 Object Lock**.
