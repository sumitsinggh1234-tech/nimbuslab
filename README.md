# 1. NimbusLab

**Sumit Singh · 2500320101197 · Problem 1**  
Fundamental Cloud Computing (25VA302) · Cloud Hackathon 2026

Simulate cloud scheduling, live migration and tenant billing across four physical hosts.

[Open the console](https://nimbuslab-two.vercel.app) and select **Credentials**. Choose **Fill** for Admin, Tenant A or Tenant B and sign in. The public demo is a shared sandbox. Use fictional data only. VMs and OS images are simulated. No real infrastructure is provisioned.

## 2. System parameters

[Central configuration](lib/config/systemParameters.ts) supplies the seed data, allocator, billing engine and console. Problem parameters are the same for every roll number.

| Resource | Configuration |
|---|---|
| Hosts | host-1 through host-4, named nimbus-node-01 through nimbus-node-04 |
| CPU per node | 16 physical cores × 1.5 = 24 vCPU |
| Memory per node | 32 GB with no overcommit |
| Online capacity at initialization | 96 vCPU and 128 GB |
| Default placement | Best-Fit minimizes normalized free CPU plus normalized free RAM. Host ID breaks ties. |
| Alternative | First-Fit in ascending host order |
| Running charges | ₹3 per vCPU-hour and ₹0.50 per GB-hour |
| Images | Ubuntu 24.04 LTS, Debian 12 Bookworm, Windows Server 2022 Datacenter, CentOS Stream 9 |

## 3. Technical architecture

![Request path and trust boundaries](docs/architecture.png)

| Layer | Responsibility |
|---|---|
| React 18, TypeScript, Vite, Tailwind, Recharts and Lucide | Render the seven console views. Refresh after mutations and every 30 seconds while visible. |
| Vercel CDN and Node functions | Serve assets, validate JWTs with Supabase Auth, validate payloads and check roles. |
| [Allocator](lib/allocation/allocator.ts) | Explain the candidate placement. PostgreSQL rechecks capacity under locks before committing. |
| Supabase PostgreSQL | Persist profiles, tenants, VMs, policies, host state, events, scaling groups and snapshots. RLS scopes tenant reads. Browser roles have no table write or mutation RPC privileges. |
| [Billing](lib/billing.ts) | Read events in 1,000-row pages. Sum running milliseconds, charge through the current time and reconcile display rounding to the nearest paisa. |

A stop releases both resources but retains host affinity. Starting or restarting a stopped VM tries the previous host before applying the current policy. Restart splits the billing interval. Migration changes the host while the same running interval continues. Termination is final.

All capacity-changing functions acquire host locks in ID order. This deliberately serializes placement on a four-node cluster. A failure rolls back the allocation and audit event together. The API uses a server-only client for these functions and passes the authenticated tenant ID for tenant operations.

**Bonus features.** Consolidation sorts running VMs by dominant normalized demand and applies first-fit decreasing in one transaction. It keeps host-1 online when idle. Energy estimates assume 100 W per idle host, or 2.4 kWh saved per full day powered off. Snapshot colors reflect the higher CPU or memory percentage. An admin can evaluate a scaling group on demand. If average reserved CPU across online hosts exceeds the threshold, one VM launches from the template. The simulator measures reservations, not guest telemetry.

## 4. Proof of zero cost

I used no credit or debit card for setup. The project uses GitHub Free, Vercel Hobby and Supabase Free. The demo runs entirely on these services and uses no paid compute, object storage or paid API. Rupee amounts in the console are simulated usage charges. The submission includes a [read-only availability check](.github/workflows/availability.yml) for the evaluation window. Free-tier quotas and service availability still apply.

## 5. Scaling to 800 simultaneous users

This is a capacity assessment. No 800-user load test was run.

- At 30-second refresh intervals, 800 visible sessions average about 27 overview requests per second. A synchronized refresh could send 800 requests at once. Each overview triggers several reads and event pagination.
- Full-history billing reads and database request limits are likely to constrain read traffic first. Cache immutable closed intervals per tenant and VM, update only open intervals and paginate the visible event feed. Stagger client refreshes and back off after throttling.
- Concurrent writes queue on the host locks. For a larger fleet, partition the pool, lock candidate rows in deterministic order and retry bounded conflicts. Keep capacity validation inside the transaction.
- Vercel can scale stateless handlers within plan limits. The API uses Supabase HTTP endpoints instead of opening a dedicated PostgreSQL connection per function. Use a transaction pooler for future direct SQL workloads. Measure lock waits, connection pressure, p95 latency, errors and egress before increasing concurrency.

## 6. Setup and REST API

Use Node.js 24, npm, Git and a fresh Supabase project. Run the SQL files in order in Supabase SQL Editor.

1. [Initial schema, policies and lifecycle functions](supabase/migrations/001_initial_schema.sql)
2. [Snapshots, consolidation and scaling](supabase/migrations/002_hardening_and_bonus.sql)

```sh
npm ci
cp .env.example .env
```

Set the Supabase URL and anonymous key in both the server and VITE variables. Keep SUPABASE_SERVICE_ROLE_KEY exclusively on the server. Set ROLL_NUMBER and PROBLEM_NUMBER=1. During local development leave GIT_COMMIT_SHA empty to read the current Git commit.

Set DEMO_ADMIN_PASSWORD and DEMO_TENANT_PASSWORD to fresh sandbox-only values. The seed creates admin@nimbuslab.local, tenant-a@nimbuslab.local and tenant-b@nimbuslab.local. It preserves existing passwords on reruns. For this disposable evaluator sandbox, set the two matching VITE_DEMO variables to enable **Fill** and **Copy**. Every VITE variable is public. Omit these passwords for private installations and supply separate credentials out of band.

```sh
npm run seed
npm test
npm run typecheck
npm run build
npm run dev
```

Open the URL printed by Vite. Its development middleware serves the same API handler. Vitest runs the SQL migrations in embedded PostgreSQL with an emulated Auth schema. The following live checks require seeded accounts. The optional concurrency exercise is for an empty test cluster and terminates its test VMs afterward.

```sh
node --env-file=.env scripts/verify.mjs http://localhost:5173
node --env-file=.env scripts/verify.mjs http://localhost:5173 --empty-cluster
```

On the hosted test cluster six simultaneous requests for 24 vCPU and 32 GB yielded four successful allocations and two capacity conflicts. Tenant A received HTTP 403 on a direct database write, a policy update and a request for Tenant B’s bill.

### API reference

All routes except health require a Supabase bearer JWT. Send JSON for mutations.

| Method | Path | Operation |
|---|---|---|
| GET | /health | Public roll_no, problem and short commit hash. Add ?ready=1 to check the database. |
| GET | /api/me | Authenticated profile and role |
| GET | /api/overview | Console state and authorized bills |
| GET | /api/hosts | Utilization, VM counts and current policy |
| PATCH | /api/hosts/power | Admin sets hostId and status |
| POST | /api/hosts/consolidate | Admin packs active machines |
| GET | /api/hosts/snapshots | Latest 240 host samples |
| GET, POST | /api/vms | List or allocate with name, vcpu, ram_gb, os_image and tenant_id for admins |
| PATCH | /api/vms/:id | Send action start, stop, restart or terminate. Admin migration uses migrate and targetHostId. |
| GET, POST | /api/tenants | List authorized tenants or create a named tenant as admin |
| GET | /api/tenants/:id/bill | Tenant-scoped charges and running intervals |
| GET | /api/events | Authorized events, newest first |
| GET, PATCH | /api/settings | Read policy or update allocation_policy as admin |
| GET, POST | /api/groups | Read groups or create one as admin using VM fields and threshold |
| POST | /api/groups/:id/evaluate | Admin triggers a threshold check |

Successful reads and changes return 200. Creates return 201. Invalid inputs return 400, missing authentication 401, denied access 403, missing resources 404 and state or capacity conflicts 409.

### Deployment

Use Vercel’s Vite preset. Set runtime variables for production and preview in the dashboard. Seed-only variables stay local. Git deployments use VERCEL_GIT_COMMIT_SHA. For CLI deployments set GIT_COMMIT_SHA to the pushed short hash and compare the deployed health response with main. The submitted build was published via the Vercel CLI. No pushes or redeployments after 22:00 IST on 26 December 2026.

## 7. Important links

- [Live console](https://nimbuslab-two.vercel.app)
- [Public health endpoint](https://nimbuslab-two.vercel.app/health)
- [GitHub repository](https://github.com/sumitsinggh1234-tech/nimbuslab)
- [Architecture diagram (PNG)](docs/architecture.png)

## 8. Declaration of individual work and AI tools

I, Sumit Singh, submit NimbusLab as my individual entry for Problem 1. I used OpenAI Codex to implement the frontend, API and database, run tests, diagnose issues, deploy the application and prepare the documentation, diagram and recorded demonstration.
