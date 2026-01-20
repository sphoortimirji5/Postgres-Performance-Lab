# Database Migration Guide

## Flyway Overview

Flyway manages database migrations using versioned SQL scripts. Migrations are applied in order, tracked in a `flyway_schema_history` table, and validated via checksums.

```mermaid
flowchart LR
    A[V1__initial.sql] --> B[V2__add_users.sql]
    B --> C[V3__add_indexes.sql]
    C --> D[(Aurora PostgreSQL)]
    
    E[flyway_schema_history] --> D
```

## Migration Types

| Type | Naming | Purpose |
|------|--------|---------|
| **Versioned** | `V1__description.sql` | Schema changes (tables, columns) |
| **Repeatable** | `R__views.sql` | Views, functions, procedures |
| **Undo** | `U1__description.sql` | Rollback scripts (Flyway Teams) |

## Directory Structure

```
migrations/
├── V1__initial_schema.sql
├── V2__create_users_table.sql
├── V3__add_performance_indexes.sql
├── V4__create_audit_table.sql
├── R__create_views.sql              # Repeatable
└── R__stored_procedures.sql         # Repeatable
```

## Configuration

### Local (`flyway.local.conf`)

```properties
flyway.url=jdbc:postgresql://localhost:5432/postgres_perf_lab
flyway.user=postgres
flyway.password=postgres
flyway.locations=filesystem:./migrations
flyway.cleanDisabled=false
```

### Production (`flyway.prod.conf`)

```properties
flyway.url=jdbc:postgresql://${DB_HOST}:5432/${DB_NAME}
flyway.user=${DB_USER}
flyway.password=${DB_PASSWORD}
flyway.locations=filesystem:./migrations
flyway.cleanDisabled=true
flyway.validateOnMigrate=true
flyway.outOfOrder=false
```

## CLI Commands

### Basic Operations

```bash
# Apply all pending migrations
flyway migrate

# Show migration status
flyway info

# Validate migrations match applied versions
flyway validate

# Repair checksum mismatches
flyway repair
```

### npm Scripts

```json
{
  "scripts": {
    "migrate": "flyway -configFiles=flyway.local.conf migrate",
    "migrate:info": "flyway -configFiles=flyway.local.conf info",
    "migrate:validate": "flyway -configFiles=flyway.local.conf validate",
    "migrate:prod": "flyway -configFiles=flyway.prod.conf migrate"
  }
}
```

## Migration Conflict Handling

### Checksum Mismatch Scenario

If a developer accidentally modifies an already-applied migration locally (e.g., editing `V1__initial_schema.sql` after it's been run), Flyway will detect a **checksum mismatch** during the next `migrate` or `validate` command.

```
Flyway detected a checksum mismatch for migration V1__initial_schema.sql
  Applied checksum : 1234567890
  Resolved checksum: 9876543210
```

### Resolution Options

| Scenario | Solution |
|----------|----------|
| **Local dev only** | Run `flyway repair` to update checksum in history table |
| **Shared environment** | Revert the file change to match the original checksum |
| **Production** | **Never modify applied migrations** — create a new migration |

### Repair Command

```bash
# Updates flyway_schema_history to match current file checksums
flyway repair
```

> [!CAUTION]
> Only use `flyway repair` in local/dev environments. In production, mismatched checksums indicate drift that must be investigated, not auto-fixed.

## Creating Migrations

### Naming Convention

```
V<version>__<description>.sql

Examples:
V1__initial_schema.sql
V2__create_users_table.sql
V2.1__add_email_column.sql
V3__add_performance_indexes.sql
```

### Example: Create Table

```sql
-- V2__create_members_table.sql
CREATE TABLE members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    eligibility_id VARCHAR(50) NOT NULL UNIQUE,
    first_name VARCHAR(100) NOT NULL,
    last_name VARCHAR(100) NOT NULL,
    date_of_birth DATE NOT NULL,
    gender VARCHAR(10),
    zip_code VARCHAR(10),
    enrollment_status VARCHAR(20) NOT NULL DEFAULT 'pending',
    enrollment_start_date DATE,
    enrollment_end_date DATE,
    plan_code VARCHAR(20),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_members_eligibility_id ON members(eligibility_id);
CREATE INDEX idx_members_enrollment_status ON members(enrollment_status);
CREATE INDEX idx_members_plan_code ON members(plan_code);
```

### Example: Add Column

```sql
-- V5__add_enrollment_source.sql
ALTER TABLE members ADD COLUMN enrollment_source VARCHAR(50);

CREATE INDEX idx_members_enrollment_source ON members(enrollment_source);
```

### Example: Repeatable (Views)

```sql
-- R__member_enrollment_stats_view.sql
CREATE OR REPLACE VIEW member_enrollment_stats AS
SELECT 
    m.plan_code,
    m.enrollment_status,
    COUNT(m.id) AS member_count,
    MIN(m.enrollment_start_date) AS earliest_enrollment,
    MAX(m.enrollment_start_date) AS latest_enrollment
FROM members m
WHERE m.enrollment_status = 'active'
GROUP BY m.plan_code, m.enrollment_status;
```

## Rollback Strategy

### Safe Rollback Approach

Since Flyway Community doesn't support undo migrations, use forward-only migrations:

```sql
-- V6__remove_deprecated_column.sql
-- Step 1: Add new column (V6)
ALTER TABLE users ADD COLUMN full_name VARCHAR(100);

-- V7__migrate_data.sql
-- Step 2: Migrate data
UPDATE users SET full_name = first_name || ' ' || last_name;

-- V8__drop_old_columns.sql
-- Step 3: Drop old columns (only after verification)
ALTER TABLE users DROP COLUMN first_name;
ALTER TABLE users DROP COLUMN last_name;
```

### Emergency Rollback

If a migration fails and needs reverting:

```bash
# 1. Identify the failed migration
flyway info

# 2. Fix the flyway_schema_history table (if corrupted)
flyway repair

# 3. Apply a corrective migration
# Example: V9__rollback_v8.sql
```

## Zero-Downtime Migrations

### Guidelines

| Safe | Unsafe |
|---------|----------|
| ADD COLUMN (nullable) | DROP COLUMN |
| ADD INDEX CONCURRENTLY | ALTER COLUMN type |
| CREATE TABLE | RENAME COLUMN |
| ADD CONSTRAINT (if fast) | DROP TABLE |

> [!IMPORTANT]
> Standard `CREATE INDEX` statements **lock the table** during index creation. Under heavy write loads, this can cause application timeouts and connection exhaustion. Always use `CREATE INDEX CONCURRENTLY` for production indexes.

### Safe Column Addition

```sql
-- V10__add_nullable_column.sql
ALTER TABLE users ADD COLUMN preferences JSONB;

-- Later: V11__set_default.sql  
UPDATE users SET preferences = '{}' WHERE preferences IS NULL;
ALTER TABLE users ALTER COLUMN preferences SET DEFAULT '{}';
ALTER TABLE users ALTER COLUMN preferences SET NOT NULL;
```

### Concurrent Index Creation (V2__add_indexes.sql)

The `V2__add_indexes.sql` migration **must** use `CREATE INDEX CONCURRENTLY` to avoid table locks:

```sql
-- V2__add_indexes.sql
-- IMPORTANT: Uses CONCURRENTLY to avoid locking during heavy writes
-- Requires flyway.executeInTransaction=false

CREATE INDEX CONCURRENTLY idx_users_email ON users(email);
CREATE INDEX CONCURRENTLY idx_users_username ON users(username);
CREATE INDEX CONCURRENTLY idx_users_created_at ON users(created_at);
```

> [!WARNING]
> `CONCURRENTLY` requires the migration to run **outside a transaction**. Configure Flyway:
> ```properties
> flyway.executeInTransaction=false
> ```

### Why CONCURRENTLY Matters

| Approach | Lock Type | Impact |
|----------|-----------|--------|
| `CREATE INDEX` | `ACCESS EXCLUSIVE` | Blocks all reads/writes until complete |
| `CREATE INDEX CONCURRENTLY` | `SHARE UPDATE EXCLUSIVE` | Allows concurrent reads/writes |

## Data Migrations

### Backfilling Data

```sql
-- V15__backfill_computed_column.sql
DO $$
DECLARE
    batch_size INT := 1000;
    total_updated INT := 0;
BEGIN
    LOOP
        WITH batch AS (
            SELECT id FROM users 
            WHERE computed_field IS NULL
            LIMIT batch_size
            FOR UPDATE SKIP LOCKED
        )
        UPDATE users SET computed_field = calculate_value()
        WHERE id IN (SELECT id FROM batch);
        
        GET DIAGNOSTICS total_updated = ROW_COUNT;
        EXIT WHEN total_updated = 0;
        
        COMMIT;
    END LOOP;
END $$;
```

## CI/CD Integration

### GitHub Actions

```yaml
- name: Run Flyway Migrations
  run: |
    flyway -url=jdbc:postgresql://${{ secrets.DB_HOST }}:5432/${{ secrets.DB_NAME }} \
           -user=${{ secrets.DB_USER }} \
           -password=${{ secrets.DB_PASSWORD }} \
           -locations=filesystem:./migrations \
           -validateOnMigrate=true \
           migrate
```

### Pre-Deployment Validation

```yaml
- name: Validate Migrations
  run: flyway validate
  
- name: Dry Run (info only)
  run: flyway info
```

## Troubleshooting

| Issue | Solution |
|-------|----------|
| Checksum mismatch | Run `flyway repair` or fix the modified file |
| Out-of-order migration | Enable `flyway.outOfOrder=true` (dev only) |
| Failed migration | Fix the SQL, repair schema history, re-run |
| Locked schema history | Check for long-running migrations, manually unlock |

## Migration Checklist

| Step | Verification |
|------|--------------|
| Migration tested locally | `flyway migrate` succeeds |
| Rollback plan documented | Forward migration or manual steps |
| Zero-downtime compatible | No breaking schema changes |
| Performance impact assessed | Large table changes use batching |
| Reviewed by team | PR approved |
| Backup taken before deploy | Aurora snapshot or pg_dump |
