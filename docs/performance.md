# Performance Optimization Techniques

This document details the specific techniques used to achieve PostgreSQL performance at scale.

---

## 1. Cursor-Based Pagination (Keyset Pagination)

Traditional `OFFSET/LIMIT` pagination degrades at **O(n)** because PostgreSQL must scan all preceding rows before returning your page. Keyset pagination uses **indexed columns** to achieve **O(1)** performance.

### The Problem with OFFSET

```sql
-- SLOW: Scans 500,000 rows before returning 50
SELECT * FROM members 
ORDER BY created_at 
OFFSET 500000 LIMIT 50;
```

| Offset | Latency |
|--------|---------|
| 1,000 | 2ms |
| 100,000 | 45ms |
| 500,000 | 180ms |
| 1,000,000 | 350ms+ |

### The Keyset Solution

```sql
-- FAST: Uses index directly, constant time
SELECT * FROM members 
WHERE (created_at, id) < ($cursor_created_at, $cursor_id)
ORDER BY created_at DESC, id DESC 
LIMIT 50;
```

**How it works:**
1. Client provides the last seen `created_at` and `id` as cursor
2. Query uses composite index to start at exact position
3. No row scanning, just index traversal

**Result:** Consistent **O(1)** performance regardless of dataset size.

---

## 2. Connection Pooling

Every PostgreSQL connection consumes ~10MB of memory and takes ~50ms to establish. Without pooling, high-concurrency workloads exhaust connections or waste latency on handshakes.

### Configuration

```typescript
// src/database/database.service.ts
import { Pool } from 'pg';

const pool = new Pool({
  max: 20,                      // Maximum pool size
  idleTimeoutMillis: 30000,     // Release idle connections after 30s
  connectionTimeoutMillis: 5000, // Fail fast if pool exhausted
});
```

### Pool Sizing Formula

```
max_connections = (num_fargate_tasks × pool_size_per_task) + headroom

Example:
- 5 Fargate tasks × 20 connections = 100 active connections
- Aurora default: 500 connections
- Headroom for migrations/admin: 50
```

**Result:** No connection overhead per request (~50ms saved per query).

**Key metric to monitor:** Pool wait time (time spent waiting for a free connection). Rising wait time usually appears before CPU or DB saturation. See [observability.md](./observability.md) for Prometheus metrics.

---

### What Fails Without These Techniques

Without pagination, pooling, and indexing, systems typically fail in this order:

1. Connection pool exhaustion
2. Increased queue wait time inside the pool
3. p95 / p99 latency spikes
4. Timeouts and retry amplification
5. Downstream backlog growth

These optimizations are designed to delay or prevent this cascade.

---

## 3. Strategic Index Design

Indexes transform **sequential scans** (O(n)) into **index scans** (O(log n)).

### Production Indexes

```sql
-- migrations/V3__add_production_indexes.sql

-- Primary lookup patterns
CREATE INDEX CONCURRENTLY idx_members_eligibility_id 
  ON members(eligibility_id);

CREATE INDEX CONCURRENTLY idx_members_enrollment_status 
  ON members(enrollment_status);

-- Pagination support (composite for cursor)
CREATE INDEX CONCURRENTLY idx_members_created_at_id 
  ON members(created_at DESC, id DESC);
```

### Why `CONCURRENTLY`?

- Standard `CREATE INDEX` **locks the table** for writes
- `CONCURRENTLY` allows writes during index creation
- Trade-off: 2-3x longer build time, but no downtime

### Verifying Index Usage

```sql
EXPLAIN ANALYZE 
SELECT * FROM members 
WHERE enrollment_status = 'ACTIVE' 
LIMIT 50;

-- Look for: "Index Scan using idx_members_enrollment_status"
-- Avoid: "Seq Scan on members"
```

---

## 4. Parameterized Queries (Prepared Statements)

PostgreSQL caches execution plans for parameterized queries, reducing CPU per query.

### Correct Pattern

```typescript
// GOOD: Parameterized (plan cached, injection-safe)
const result = await pool.query(
  'SELECT * FROM members WHERE id = $1',
  [memberId]
);
```

### Anti-Pattern

```typescript
// BAD: String interpolation (re-planned every time, SQL injection risk)
const result = await pool.query(
  `SELECT * FROM members WHERE id = '${memberId}'`
);
```

### When Plan Caching Helps

| Scenario | Benefit |
|----------|---------|
| Same query shape, different values | High (plan reused) |
| Dynamic column selection | None (new plan each time) |
| Dynamic WHERE clauses | None (new plan each time) |

> **Note:** Plan caching benefits repeated identical query shapes. Dynamically constructed queries (varying columns, table names) won't benefit.

> **PostgreSQL nuance:** PostgreSQL may choose generic vs custom plans based on cost. Plan caching is beneficial for stable query shapes, but highly skewed parameter values can sometimes perform better with custom plans.

---

## 5. Minimal Payload Design

Reducing data transfer improves latency and reduces memory pressure.

### Techniques

| Technique | Implementation |
|-----------|----------------|
| Pagination | Return 50 rows max per request |
| Column selection | Avoid `SELECT *` in hot paths |
| Compact cursors | Base64-encoded `created_at|id` |

### Cursor Encoding

```typescript
// Encode cursor for client
const cursor = Buffer.from(`${createdAt}|${id}`).toString('base64');

// Decode cursor from client
const [createdAt, id] = Buffer.from(cursor, 'base64')
  .toString()
  .split('|');
```

---

## 6. N+1 Query Prevention

The N+1 problem occurs when fetching related data requires 1 + N queries instead of 1.

### The Problem

```typescript
// BAD: N+1 pattern (51 queries for 50 members)
const members = await db.query('SELECT * FROM members LIMIT 50');  // 1 query

for (const member of members.rows) {
  const location = await db.query(
    'SELECT * FROM locations WHERE member_id = $1', 
    [member.id]
  );  // N queries!
  member.location = location.rows[0];
}
```

### The Solution

```typescript
// GOOD: Single query with JOIN (1 query total)
const result = await db.query(`
  SELECT m.*, l.city, l.state
  FROM members m
  LEFT JOIN member_locations l 
    ON l.member_id = m.id 
    AND l.is_primary = true
  LIMIT 50
`);
```

### Endpoint

`GET /members/with-locations` implements this pattern.

**Result:** 1 query vs 51 queries for 50 members (**98% reduction**).

> **Note:** JOINs can increase row width and duplication. Use them when access patterns are predictable and bounded.

---

## Performance Verification

Use `EXPLAIN ANALYZE` to verify query performance:

```sql
EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT)
SELECT * FROM members 
WHERE enrollment_status = 'ACTIVE'
ORDER BY created_at DESC, id DESC
LIMIT 50;
```

Key metrics to check:
- **Execution Time**: Should be <10ms for indexed queries
- **Rows Scanned**: Should match rows returned (no waste)
- **Index Usage**: Verify index scan, not sequential scan

---

## Related Documentation

- [Testing Guide](./testing.md) – Performance and stress test procedures
- [Production Guide](./production.md) – Aurora configuration and scaling
- [Local Development](./local.md) – Running performance tests locally
