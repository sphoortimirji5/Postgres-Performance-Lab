# Production Deployment Guide

## Infrastructure Overview

```mermaid
flowchart TB
    subgraph Internet
        A[Users]
    end

    subgraph AWS["AWS Region"]
        B[Application Load Balancer]
        
        subgraph VPC
            subgraph Public["Public Subnets"]
                C[NAT Gateway]
            end
            
            subgraph Private["Private Subnets"]
                D[ECS Fargate Tasks]
                E[(Aurora PostgreSQL)]
            end
        end
        
        F[ECR]
        G[Secrets Manager]
        H[CloudWatch]
    end

    A --> B
    B --> D
    D --> E
    D --> C
    F -.-> D
    G -.-> D
    D --> H
```

## Infrastructure Requirements

| Component | Specification |
|-----------|---------------|
| **Aurora PostgreSQL** | db.r6g.large (2 vCPU, 16 GB RAM) minimum |
| **ECS Fargate** | 0.5 vCPU, 1 GB RAM per task (scale as needed) |
| **Application Load Balancer** | HTTPS termination, health checks |
| **VPC** | 2+ AZs, public + private subnets |

## Environment Variables

Production environment variables stored in AWS Secrets Manager:

```env
# Application
NODE_ENV=production
PORT=3000

# Database (from Secrets Manager)
DATABASE_HOST=<aurora-cluster-endpoint>
DATABASE_PORT=5432
DATABASE_NAME=postgres_perf_lab
DATABASE_USER=<from-secrets-manager>
DATABASE_PASSWORD=<from-secrets-manager>
DATABASE_SSL=true

# JWT (from Secrets Manager)
JWT_SECRET=<from-secrets-manager>
JWT_EXPIRES_IN=15m

# Logging
LOG_LEVEL=info
LOG_PRETTY=false
```

## Aurora PostgreSQL Configuration

### Connection String

```
postgresql://<user>:<password>@<cluster-endpoint>:5432/postgres_perf_lab?sslmode=require
```

### Recommended Parameters

| Parameter | Value | Reason |
|-----------|-------|--------|
| `max_connections` | 1000 | Aurora scales storage automatically |
| `shared_buffers` | 25% of RAM | Aurora manages buffer cache |
| `work_mem` | 64MB | Complex query sorting |
| `maintenance_work_mem` | 512MB | Index creation, VACUUM |

### Connection Pooling

Aurora PostgreSQL includes built-in connection pooling via RDS Proxy:

```mermaid
flowchart LR
    A[ECS Tasks] --> B[RDS Proxy]
    B --> C[(Aurora Primary)]
    B --> D[(Aurora Replica)]
```

### Aurora Performance Insights

Use Performance Insights to detect and diagnose database bottlenecks:

#### Detecting IO:XactSync Waits

During high-frequency transaction storms (bulk inserts, rapid commits), Aurora may exhibit **IO:XactSync** wait events. This indicates the database is waiting for transaction log synchronization.

```
Top Wait Events:
1. IO:XactSync          45.2%  -- High commit rate bottleneck
2. CPU                  23.1%
3. LWLock:BufferMapping  8.3%
```

#### Mitigation Strategies

| Issue | Solution |
|-------|----------|
| High IO:XactSync | Batch inserts, reduce commit frequency |
| Connection storms | Enable RDS Proxy connection pooling |
| CPU saturation | Scale to larger instance or add read replicas |

#### Enabling Performance Insights

```yaml
# CloudFormation / CDK
PerformanceInsightsEnabled: true
PerformanceInsightsRetentionPeriod: 7  # days (free tier)
```

#### Query Analysis

Access via AWS Console → RDS → Performance Insights:
- **Top SQL**: Identify slow queries consuming the most DB time
- **Wait Events**: Detect I/O, lock, and CPU contention
- **Load by Waits**: Correlate wait events with specific queries

## ECS Fargate Task Definition

Key configuration:

```json
{
  "family": "postgres-perf-lab",
  "cpu": "512",
  "memory": "1024",
  "networkMode": "awsvpc",
  "containerDefinitions": [
    {
      "name": "api",
      "image": "<account>.dkr.ecr.<region>.amazonaws.com/postgres-perf-lab:latest",
      "portMappings": [
        { "containerPort": 3000, "protocol": "tcp" }
      ],
      "secrets": [
        { "name": "DATABASE_PASSWORD", "valueFrom": "arn:aws:secretsmanager:..." }
      ],
      "logConfiguration": {
        "logDriver": "awslogs",
        "options": {
          "awslogs-group": "/ecs/postgres-perf-lab",
          "awslogs-region": "<region>",
          "awslogs-stream-prefix": "api"
        }
      },
      "healthCheck": {
        "command": ["CMD-SHELL", "curl -f http://localhost:3000/health/live || exit 1"],
        "interval": 30,
        "timeout": 5,
        "retries": 3
      }
    }
  ]
}
```

## Health Checks

### ALB Health Check

| Setting | Value |
|---------|-------|
| Path | `/health/ready` |
| Interval | 30 seconds |
| Timeout | 5 seconds |
| Healthy threshold | 2 |
| Unhealthy threshold | 3 |

### Container Health Check

```typescript
// src/health/health.controller.ts
@Get('live')
liveness() {
  return { status: 'ok' };
}

@Get('ready')
async readiness() {
  await this.db.query('SELECT 1');
  return { status: 'ok', database: 'connected' };
}
```

## Scaling Strategy

### Auto Scaling Policy

```yaml
ScalableTarget:
  MinCapacity: 2
  MaxCapacity: 10

ScalingPolicy:
  PolicyType: TargetTrackingScaling
  TargetValue: 70.0
  PredefinedMetricType: ECSServiceAverageCPUUtilization
  ScaleInCooldown: 300
  ScaleOutCooldown: 60
```

### Aurora Auto Scaling

- **Read Replicas**: 1-15 replicas based on CPU utilization
- **Storage**: Automatically scales up to 128 TB

## Deployment Pipeline

```mermaid
flowchart LR
    A[Git Push] --> B[Build & Test]
    B --> C[Build Docker Image]
    C --> D[Push to ECR]
    D --> E[Run Flyway Migrations]
    E --> F[Deploy to ECS]
    F --> G[Health Check]
```

### Flyway in CI/CD

```bash
# Run migrations before deployment
flyway -url=jdbc:postgresql://${DB_HOST}:5432/${DB_NAME} \
       -user=${DB_USER} \
       -password=${DB_PASSWORD} \
       -locations=filesystem:./migrations \
       migrate
```

## SSL/TLS Configuration

### Database Connection

Aurora PostgreSQL requires SSL:

```typescript
const config = {
  ssl: {
    rejectUnauthorized: true,
    ca: fs.readFileSync('/path/to/rds-ca-bundle.pem'),
  },
};
```

### ALB HTTPS

- Certificate via AWS Certificate Manager (ACM)
- Redirect HTTP → HTTPS
- TLS 1.2+ only

## Production Scale Expectations

### Capacity by Instance Type

| Aurora Instance | vCPU | RAM | Estimated RPS | Concurrent Connections |
|-----------------|------|-----|---------------|------------------------|
| db.r6g.medium | 1 | 8 GB | 500-1,000 | 100-200 |
| db.r6g.large | 2 | 16 GB | 1,500-3,000 | 200-400 |
| db.r6g.xlarge | 4 | 32 GB | 4,000-8,000 | 400-800 |
| db.r6g.2xlarge | 8 | 64 GB | 10,000-15,000 | 800-1,500 |

### Scaling with Read Replicas

| Configuration | Read RPS | Write RPS | Total |
|---------------|----------|-----------|-------|
| Primary only | 3,000 | 3,000 | 3,000 |
| Primary + 1 replica | 3,000 | 1,500 | 4,500 |
| Primary + 5 replicas | 15,000 | 1,500 | 16,500 |

### Key Metrics to Monitor

| Metric | Warning | Critical | Action |
|--------|---------|----------|--------|
| CPU Utilization | > 70% | > 85% | Scale up or add replicas |
| Database Connections | > 80% max | > 90% max | Increase pool or use RDS Proxy |
| Read Latency (p95) | > 50ms | > 100ms | Check query plans, add indexes |
| Write Latency (p95) | > 100ms | > 200ms | Scale up instance |
| IO:XactSync Waits | > 30% | > 50% | Batch writes, reduce commit frequency |
| Freeable Memory | < 25% | < 10% | Scale up instance |

### Stress Test Results (Reference)

Run locally with 1M members (`npm run test:stress`):

```
Paginated @ 50c:  ~2,000-4,000 RPS, p95 < 20ms
Lookup @ 50c:     ~3,000-6,000 RPS, p95 < 10ms
Insert @ 10c:     ~500-1,000 RPS, p95 < 30ms
```

Production (Aurora db.r6g.large) typically shows 3-5x improvement over local Docker PostgreSQL.

### Recommendations for 1M+ Members

1. **Use cursor-based pagination** - Implemented via `GET /members?cursor=<token>`
2. **Enable RDS Proxy** - Handles connection pooling and failover
3. **Add read replicas** - Route read traffic to replicas for scale
4. **Monitor Performance Insights** - Watch for IO:XactSync and lock waits
5. **Consider partitioning** - At 10M+ rows, partition by `created_at`

