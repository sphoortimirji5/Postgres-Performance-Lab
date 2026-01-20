# Observability Guide

## Overview

```mermaid
flowchart LR
    subgraph Application
        A[NestJS API]
    end

    subgraph Observability
        B[Structured Logs]
        C[Metrics]
        D[Traces]
    end

    subgraph AWS
        E[CloudWatch Logs]
        F[CloudWatch Metrics]
        G[X-Ray]
    end

    A --> B --> E
    A --> C --> F
    A --> D --> G
```

## Structured Logging

### Configuration with nestjs-pino

```typescript
// src/app.module.ts
import { LoggerModule } from 'nestjs-pino';

@Module({
  imports: [
    LoggerModule.forRoot({
      pinoHttp: {
        level: process.env.LOG_LEVEL || 'info',
        transport: process.env.LOG_PRETTY === 'true'
          ? { target: 'pino-pretty' }
          : undefined,
        redact: ['req.headers.authorization', 'password', 'ssn'],
        formatters: {
          level: (label) => ({ level: label }),
        },
      },
    }),
  ],
})
export class AppModule {}
```

### Usage

```typescript
import { Logger } from 'nestjs-pino';

@Injectable()
export class UserService {
  constructor(private readonly logger: Logger) {}

  async createUser(dto: CreateUserDto) {
    this.logger.log({ userId: user.id }, 'User created');
    
    this.logger.warn({ userId, attempts }, 'Multiple login attempts');
    
    this.logger.error({ error, userId }, 'Failed to create user');
  }
}
```

### Log Format

**Local (pretty)**:
```
[10:23:45] INFO: User created
    userId: "123"
    requestId: "abc-def"
```

**Production (JSON)**:
```json
{"level":"info","time":1642345678,"msg":"User created","userId":"123","requestId":"abc-def"}
```

## Metrics Collection

### Prometheus with nestjs-prometheus

```typescript
// src/metrics/metrics.module.ts
import { PrometheusModule } from '@willsoto/nestjs-prometheus';

@Module({
  imports: [
    PrometheusModule.register({
      path: '/metrics',
      defaultMetrics: { enabled: true },
    }),
  ],
})
export class MetricsModule {}
```

### Custom Metrics

```typescript
// src/metrics/custom-metrics.service.ts
@Injectable()
export class CustomMetricsService {
  private readonly requestCounter: Counter;
  private readonly queryDuration: Histogram;

  constructor(@InjectMetric('http_requests_total') requestCounter: Counter) {
    this.requestCounter = requestCounter;
    
    this.queryDuration = new Histogram({
      name: 'db_query_duration_seconds',
      help: 'Database query duration in seconds',
      labelNames: ['query_type'],
      buckets: [0.01, 0.05, 0.1, 0.5, 1, 5],
    });
  }

  recordQuery(type: string, durationMs: number) {
    this.queryDuration.labels(type).observe(durationMs / 1000);
  }
}
```

### Key Metrics

| Metric | Type | Labels | Purpose |
|--------|------|--------|---------|
| `http_requests_total` | Counter | method, path, status | Request volume |
| `http_request_duration_seconds` | Histogram | method, path | Latency distribution |
| `db_query_duration_seconds` | Histogram | query_type | Database performance |
| `db_connections_active` | Gauge | - | Connection pool utilization |
| `auth_failures_total` | Counter | reason | Security monitoring |

## Database Metrics

### Connection Pool Monitoring

```typescript
// src/database/database-metrics.service.ts
@Injectable()
export class DatabaseMetricsService {
  constructor(
    private readonly pool: Pool,
    @InjectMetric('db_connections') private gauge: Gauge,
  ) {
    setInterval(() => this.collectMetrics(), 10000);
  }

  private collectMetrics() {
    this.gauge.labels('total').set(this.pool.totalCount);
    this.gauge.labels('idle').set(this.pool.idleCount);
    this.gauge.labels('waiting').set(this.pool.waitingCount);
  }
}
```

### Query Performance

```typescript
// Wrap queries to measure duration
async executeQuery<T>(name: string, query: () => Promise<T>): Promise<T> {
  const start = Date.now();
  try {
    return await query();
  } finally {
    this.metrics.recordQuery(name, Date.now() - start);
  }
}
```

## Distributed Tracing

### AWS X-Ray Integration

```typescript
// src/main.ts
import * as AWSXRay from 'aws-xray-sdk';
import * as pg from 'pg';

// Instrument PostgreSQL
AWSXRay.capturePostgres(pg);

// Instrument HTTP
AWSXRay.captureHTTPsGlobal(require('http'));
```

### Custom Segments

```typescript
@Injectable()
export class AnalyticsService {
  async processData(data: Data) {
    const segment = AWSXRay.getSegment();
    const subsegment = segment.addNewSubsegment('process-analytics');
    
    try {
      await this.analyze(data);
      subsegment.close();
    } catch (error) {
      subsegment.addError(error);
      subsegment.close();
      throw error;
    }
  }
}
```

## Health Endpoints

```typescript
// src/health/health.controller.ts
@Controller('health')
export class HealthController {
  constructor(
    private db: DatabaseService,
    private health: HealthCheckService,
  ) {}

  @Get('live')
  liveness() {
    return { status: 'ok', timestamp: new Date().toISOString() };
  }

  @Get('ready')
  async readiness() {
    return this.health.check([
      () => this.db.pingCheck('database', { timeout: 3000 }),
    ]);
  }
}
```

## SLIs and SLOs

### Service Level Indicators

| SLI | Measurement |
|-----|-------------|
| **Availability** | % of successful health checks |
| **Latency** | p50, p95, p99 request duration |
| **Error Rate** | % of 5xx responses |
| **Throughput** | Requests per second |

### Service Level Objectives

| SLO | Target | Measurement Window |
|-----|--------|-------------------|
| Availability | 99.9% | 30 days |
| Latency (p95) | < 200ms | 30 days |
| Error Rate | < 0.1% | 30 days |

### Alerting Thresholds

```yaml
# CloudWatch Alarm example
Alarms:
  HighLatency:
    Metric: http_request_duration_seconds
    Statistic: p95
    Threshold: 0.5
    Period: 300
    EvaluationPeriods: 2

  HighErrorRate:
    Metric: http_requests_total{status=~"5.."}
    Threshold: 0.01  # 1%
    Period: 300
```

## Local vs Production

### Local Testing

```bash
# Start app with metrics
npm run start:dev

# View metrics
curl http://localhost:3000/metrics

# View logs (pretty printed)
LOG_PRETTY=true npm run start:dev
```

### Production Configuration

| Aspect | Local | Production |
|--------|-------|------------|
| **Log format** | Pretty-printed | JSON |
| **Log level** | debug | info |
| **Metrics endpoint** | `/metrics` | Internal only (via ALB) |
| **Tracing** | Disabled | X-Ray enabled |
| **PII redaction** | Enabled | Enabled |

### CloudWatch Dashboard

Key widgets to include:

1. **Request Rate** - Time series of requests per minute
2. **Latency Distribution** - p50, p95, p99 latencies
3. **Error Rate** - 4xx and 5xx responses
4. **Database Connections** - Active, idle, waiting
5. **ECS Task Health** - Task count, CPU, memory
