# Postgres Performance Lab

A focused performance and scaling lab for **PostgreSQL on AWS Aurora**, built with **NestJS** and deployed on **ECS Fargate**. This repo exists to *measure, reason about, and validate* database limits before production.

---

## Problem Statement

PostgreSQL performance problems usually surface late:

- Connection exhaustion under load
- Rising p95 / p99 latency
- Replica lag during read scaling
- Inefficient pagination at depth
- N+1 query patterns hiding in ORMs

This lab provides a **controlled environment** to reproduce these issues, quantify limits, and test fixes *before* they hit production.

---

## TL;DR

- **NestJS API** using `pg` driver (no ORM magic)
- **Flyway** for explicit, SQL-first schema control
- **Aurora PostgreSQL** with connection pooling
- **ECS Fargate** for controlled concurrency
- **JWT auth** via Passport.js
- **Prometheus metrics** + structured logs
- Designed to answer: *"What breaks first when RPS increases?"*

---

## Quick Start

```bash
# Clone
git clone <repo>
cd Postgres-Performance-Lab

# Install deps
npm install

# Env
cp .env.example .env.local

# Start Postgres
docker-compose up -d postgres

# Migrate
npm run migrate

# Run API
npm run start:dev
```

---

## Architecture

```mermaid
flowchart TB
    subgraph Client
        A[API Client]
    end

    subgraph AWS["AWS Cloud"]
        subgraph VPC["VPC"]
            subgraph ECS["ECS Fargate"]
                B[NestJS API]
            end
            
            subgraph RDS["Amazon RDS"]
                C[(Aurora PostgreSQL)]
            end
        end
        
        D[ECR]
        E[Secrets Manager]
        F[CloudWatch]
    end

    A -->|HTTPS + JWT| B
    B -->|SSL/TLS| C
    D -->|Container Image| B
    E -->|DB Credentials| B
    B -->|Logs & Metrics| F
```

**Observability:** Prometheus metrics + structured JSON logs (CloudWatch-compatible)

---

## Tech Stack

| Component | Technology |
|-----------|------------|
| Runtime | Node.js 20 LTS |
| Framework | NestJS 10.x |
| Database | Aurora PostgreSQL 15 |
| Migrations | Flyway |
| Auth | JWT + Passport.js |
| Containers | Docker + ECS Fargate |
| IaC | AWS CDK / CloudFormation |
| Metrics | Prometheus |

---

## Environment Hub

| Environment | Purpose | Docs |
|-------------|---------|------|
| Local | Dev + profiling | [docs/local.md](docs/local.md) |
| Production | ECS + Aurora | [docs/production.md](docs/production.md) |
| Security | Auth + secrets | [docs/security.md](docs/security.md) |
| Observability | Metrics + logs | [docs/observability.md](docs/observability.md) |
| Migrations | Flyway strategy | [docs/migration.md](docs/migration.md) |

---

## Key Design Decisions

### Why Flyway (not TypeORM migrations)

- **SQL-first**: Direct PostgreSQL control, no abstraction leaks
- **Repeatable migrations**: Idempotent scripts for views/functions
- **Checksum validation**: Detects drift between environments
- **CI/CD native**: Pipeline-friendly execution

Schema changes are *explicit and reviewable*.

### Why Aurora PostgreSQL

- **Auto-scaling storage**: Up to 128 TB without intervention
- **Reader endpoints**: Horizontal read scale with <10ms lag
- **Performance Insights**: Built-in query analysis
- **Global Database**: Cross-region DR option

Aurora is treated as a **bounded resource**, not an infinite sink.

### Why ECS Fargate

- **No node management**: Serverless containers
- **Predictable concurrency**: Task count = connection budget
- **IAM per task**: Fine-grained security
- **Stress-testable**: Easy to push DB connection limits

---

## Scale & Limits

Target envelopes (not guarantees):

| Metric | Expected Range |
|--------|----------------|
| Concurrent DB connections | 100–500 per writer |
| Sustained RPS | 1k–5k (query dependent) |
| Fargate tasks | 1–10 |
| Database size | Up to 128 TB |

**Key insight:** RPS grows faster than safe DB connections.

---

## How Performance Is Achieved

| Technique | Why It Matters | Details |
|-----------|----------------|---------|
| **Keyset Pagination** | OFFSET is O(n), keyset is O(1) | [docs/performance.md](docs/performance.md#1-cursor-based-pagination-keyset-pagination) |
| **Connection Pooling** | Connections are expensive (~10MB each) | [docs/performance.md](docs/performance.md#2-connection-pooling) |
| **Strategic Indexes** | Index scans >> sequential scans | [docs/performance.md](docs/performance.md#3-strategic-index-design) |
| **Parameterized Queries** | Plan reuse + injection safety | [docs/performance.md](docs/performance.md#4-parameterized-queries-prepared-statements) |
| **N+1 Prevention** | 1 query vs N+1 queries | [docs/performance.md](docs/performance.md#6-n1-query-prevention) |

See **[docs/performance.md](docs/performance.md)** for implementation examples and benchmarks.

---

## Performance Testing

### Test Scripts

| Test | Command | Purpose | Prod Safe |
|------|---------|---------|-----------|
| Seed | `npm run seed:members` | Generate 1M test members | No |
| Perf | `npm run test:perf` | Measure query latencies | No |
| Stress | `npm run test:stress` | Concurrent load testing | No |
| Smoke | `npm run test:smoke` | Post-deploy validation | **Yes** |

### Metrics Collected

- **p50 / p95 / p99** latency
- **RPS** achieved
- **Error rate**
- **EXPLAIN ANALYZE** output
- **Connection utilization**

### Sample Results

| Scenario | Concurrency | RPS | p95 (ms) |
|----------|-------------|-----|----------|
| Paginated | 10 | 3,500 | 4.2 |
| Paginated | 50 | 4,200 | 18.5 |
| Lookup | 50 | 6,100 | 8.3 |

---

## What This Lab Is *Not*

- Not an ORM benchmark
- Not a generic CRUD app
- Not optimized for writes

This repo is about **understanding limits**, not hiding them.

---

## Project Structure

```
Postgres-Performance-Lab/
├── src/
│   ├── app.module.ts           # Root NestJS module
│   ├── main.ts                 # Application entry point
│   ├── auth/                   # JWT authentication module
│   ├── health/                 # Health check endpoints
│   └── performance/            # Performance testing module
├── migrations/                 # Flyway SQL migrations
│   ├── V1__initial_schema.sql
│   └── V2__add_indexes.sql
├── docs/                       # Documentation
├── docker-compose.yml          # Local development
├── Dockerfile                  # Production container
└── flyway.conf                 # Flyway configuration
```

---

## License

MIT
