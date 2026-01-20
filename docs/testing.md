# Testing Strategy

## Test Types

| Type | Command | Purpose | Safe for Prod? |
|------|---------|---------|----------------|
| Unit | `npm test` | Controller/service logic | N/A (no DB) |
| E2E | `npm run test:e2e` | API integration | No |
| Smoke | `npm run test:smoke` | Post-deploy validation | **Yes** |
| Perf | `npm run test:perf` | Query latencies | No |
| Stress | `npm run test:stress` | Concurrent load | No |

## Running Tests

### Unit Tests

```bash
npm test
npm run test:cov  # With coverage
```

### E2E Tests (requires local DB)

```bash
docker-compose up -d
flyway -configFiles=flyway.local.conf migrate
npm run test:e2e
```

### Smoke Tests (production-safe)

```bash
# Local
npm run test:smoke

# Production
npm run test:smoke -- --url https://your-alb-url
```

## CI/CD Pipeline

The pipeline (`.github/workflows/ci-cd.yml`) runs:

1. **test** - Unit tests + E2E with ephemeral PostgreSQL
2. **build** - Docker image to ECR
3. **deploy** - Flyway migrations + CDK deploy
4. **smoke-test** - Production validation

## Canary Deployment Strategy

### Recommended Approach

1. **Blue-Green with ALB**
   - Deploy new version to separate target group
   - Shift 10% traffic initially
   - Monitor for 5 minutes
   - If healthy, shift 100%

2. **ECS Rolling Update (Current)**
   - Default deployment type
   - Replaces tasks one at a time
   - ALB health checks prevent bad deploys

### Canary Configuration (CDK)

To enable true canary deployments, add to `api-stack.ts`:

```typescript
// Use CodeDeploy for canary
const deploymentGroup = new codedeploy.EcsDeploymentGroup(this, 'DeploymentGroup', {
  service: fargateService.service,
  deploymentConfig: codedeploy.EcsDeploymentConfig.CANARY_10PERCENT_5MINUTES,
  alarms: [/* CloudWatch alarms */],
  autoRollback: {
    failedDeployment: true,
    stoppedDeployment: true,
    deploymentInAlarm: true,
  },
});
```

### Rollback Triggers

Configure automatic rollback on:
- p95 latency > 200ms
- Error rate > 1%
- Health check failures

## Pre-Production Checklist

- [ ] Unit tests pass (`npm test`)
- [ ] E2E tests pass (`npm run test:e2e`)
- [ ] Docker build succeeds (`docker build -t app .`)
- [ ] Flyway migrations validated (`flyway validate`)
- [ ] No `STRESS` or `seed` scripts in deploy
