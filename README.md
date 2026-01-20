# Postgres Performance Lab

A NestJS-based performance testing and optimization laboratory for PostgreSQL databases, deployed on AWS ECS Fargate with Aurora PostgreSQL.

## Problem Statement

PostgreSQL performance tuning requires systematic analysis of query patterns, index effectiveness, and connection management. This project provides a structured environment for benchmarking, profiling, and optimizing PostgreSQL workloads before production deployment.

## TL;DR

- **NestJS API** with robust PostgreSQL connectivity via `pg` driver
- **Flyway migrations** for versioned, repeatable database schema management
- **Aurora PostgreSQL** in production with connection pooling
- **JWT authentication** with Passport.js for secure API access
- **AWS ECS Fargate** deployment with auto-scaling capabilities
- **Comprehensive observability** via structured logging and Prometheus metrics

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

## Tech Stack

| Component | Technology |
|-----------|------------|
| **Runtime** | Node.js 20 LTS |
| **Framework** | NestJS 10.x |
| **Database** | Aurora PostgreSQL 15.x |
| **Migrations** | Flyway |
| **Authentication** | JWT + Passport.js |
| **Container** | Docker + ECS Fargate |
| **IaC** | AWS CDK / CloudFormation |

## Quick Start

```bash
# Clone repository
git clone <repository-url>
cd Postgres-Performance-Lab

# Install dependencies
npm install

# Configure environment
cp .env.example .env.local

# Start local PostgreSQL
docker-compose up -d postgres

# Run Flyway migrations
npm run migrate

# Start development server
npm run start:dev
```

## Environment Hub

| Environment | Purpose | Documentation |
|-------------|---------|---------------|
| **Local** | Development and testing | [docs/local.md](docs/local.md) |
| **Production** | AWS ECS Fargate + Aurora | [docs/production.md](docs/production.md) |
| **Security** | Authentication, secrets, hardening | [docs/security.md](docs/security.md) |
| **Observability** | Logging, metrics, tracing | [docs/observability.md](docs/observability.md) |
| **Migration** | Flyway schema versioning | [docs/migration.md](docs/migration.md) |

## Key Design Decisions

### Why Flyway over TypeORM Migrations?

Flyway provides:
- **SQL-first approach**: Direct control over PostgreSQL-specific features
- **Repeatable migrations**: Idempotent scripts for views, functions, and stored procedures
- **Checksum validation**: Detects drift between environments
- **CI/CD integration**: Native support for pipeline execution

### Why Aurora PostgreSQL?

- **Auto-scaling storage**: Up to 128 TB without manual intervention
- **Read replicas**: Up to 15 replicas with sub-10ms replica lag
- **Global Database**: Cross-region disaster recovery
- **Performance Insights**: Built-in query analysis

### Why ECS Fargate?

- **Serverless containers**: No EC2 instance management
- **Cost optimization**: Pay only for vCPU and memory used
- **Auto-scaling**: Target tracking based on CPU/memory or custom metrics
- **Security**: Task-level IAM roles, VPC integration

## Scale & Limits

| Metric | Expected Value |
|--------|----------------|
| **Concurrent connections** | 100-500 per Aurora instance |
| **Requests per second** | 1,000-5,000 RPS (depends on query complexity) |
| **Fargate tasks** | 1-10 (auto-scaled) |
| **Database size** | Up to 128 TB |

## How Performance is Achieved

### 1. Cursor-Based Pagination (Keyset Pagination)

Instead of `OFFSET/LIMIT` which degrades at O(n), we use keyset pagination:

```sql
-- SLOW: Offset pagination (scans all previous rows)
SELECT * FROM members ORDER BY created_at OFFSET 500000 LIMIT 50;

-- FAST: Keyset pagination (uses index directly)
SELECT * FROM members 
WHERE (created_at, id) < ($cursor_created_at, $cursor_id)
ORDER BY created_at DESC, id DESC 
LIMIT 50;
```

**Result:** Consistent O(1) performance regardless of dataset size.

### 2. Connection Pooling

```typescript
// database.service.ts
const pool = new Pool({
  max: 20,                    // Reuse connections
  idleTimeoutMillis: 30000,   // Release idle connections
  connectionTimeoutMillis: 5000,
});
```

**Result:** No connection overhead per request (~50ms saved per query).

### 3. Strategic Indexes

```sql
-- migrations/V1__create_members_table.sql
CREATE INDEX CONCURRENTLY idx_members_eligibility_id ON members(eligibility_id);
CREATE INDEX CONCURRENTLY idx_members_enrollment_status ON members(enrollment_status);
CREATE INDEX CONCURRENTLY idx_members_created_at ON members(created_at);
```

**Result:** Index scans instead of sequential scans.

### 4. Parameterized Queries (Prepared Statements)

```typescript
// GOOD: Parameterized (plan cached)
await pool.query('SELECT * FROM members WHERE id = $1', [id]);

// BAD: String interpolation (re-planned every time)
await pool.query(`SELECT * FROM members WHERE id = '${id}'`);
```

**Result:** Query plan caching + SQL injection prevention.

> **Note:** Plan caching only helps when the same query shape runs repeatedly. Dynamic queries with varying structure won't benefit from caching.

### 5. Minimal Payload

- Pagination returns only requested page (50 rows default)
- No `SELECT *` in hot paths where possible
- Cursor is base64-encoded `created_at|id` (compact)

### 6. N+1 Query Prevention

When fetching members with related data (e.g., locations), we use **JOINs** instead of N+1 queries:

```typescript
// BAD: N+1 (1 + N queries)
const members = await this.findAll();           // 1 query
for (const member of members) {
    member.location = await findLocation(member.id); // N queries!
}

// GOOD: Single query with JOIN
const result = await db.query(`
    SELECT m.*, l.city, l.state
    FROM members m
    LEFT JOIN member_locations l ON l.member_id = m.id AND l.is_primary = true
    LIMIT 50
`);
```

**Endpoint:** `GET /members/with-locations`

**Result:** 1 query vs 51 queries for 50 members (98% reduction).

## Performance Testing



### Test Scripts

| Script | Command | Purpose | Production Safe? |
|--------|---------|---------|------------------|
| Seed Data | `npm run seed:members` | Generate 1M test members | No |
| Perf Test | `npm run test:perf` | Measure query latencies | No |
| Stress Test | `npm run test:stress` | Concurrent load testing | No |
| Smoke Test | `npm run test:smoke` | Post-deploy validation | **Yes** |

### Connection Configuration

| Parameter | Perf Test | Stress Test |
|-----------|-----------|-------------|
| Pool Size | 20 | 50 |
| Concurrency Levels | N/A | 1, 10, 25, 50 |
| Test Duration | 100 iterations | 10 seconds per test |
| Warmup Queries | 5 | 0 |

### Metrics Collected

| Metric | Description |
|--------|-------------|
| **p50 (median)** | 50th percentile latency |
| **p95** | 95th percentile latency |
| **p99** | 99th percentile latency |
| **RPS** | Requests per second achieved |
| **Error Rate** | Failed queries / total |
| **EXPLAIN ANALYZE** | Query execution plan |

### Sample Stress Test Output

```
=== Stress Test Results ===

| Test                       | Concurrency | RPS   | p95 (ms) | Errors |
|----------------------------|-------------|-------|----------|--------|
| Paginated @ 1 concurrent   | 1           | 800   | 1.5      | 0      |
| Paginated @ 10 concurrent  | 10          | 3,500 | 4.2      | 0      |
| Paginated @ 50 concurrent  | 50          | 4,200 | 18.5     | 0      |
| Lookup @ 50 concurrent     | 50          | 6,100 | 8.3      | 0      |
```

### Running Performance Tests

```bash
# 1. Start local PostgreSQL
docker-compose up -d

# 2. Run migrations
flyway -configFiles=flyway.local.conf migrate

# 3. Seed 1M test members (~5-10 min)
npm run seed:members

# 4. Run performance tests
npm run test:perf

# 5. Run stress tests
npm run test:stress
```

For production scale expectations, see [docs/production.md](docs/production.md#production-scale-expectations).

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

## License

MIT
