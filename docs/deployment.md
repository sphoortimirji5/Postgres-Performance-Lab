# Deployment Guide

## Prerequisites

- AWS CLI configured with appropriate credentials
- Docker installed
- Node.js 20+
- AWS CDK CLI (`npm install -g aws-cdk`)

## Architecture

```
                    ┌─────────────────────────────────────────┐
                    │               AWS Cloud                  │
                    │  ┌────────────────────────────────────┐  │
                    │  │              VPC                   │  │
Internet ──► ALB ──►│  │  ┌──────────┐    ┌─────────────┐  │  │
                    │  │  │  Fargate │───►│   Aurora    │  │  │
                    │  │  │  (API)   │    │ PostgreSQL  │  │  │
                    │  │  └──────────┘    └─────────────┘  │  │
                    │  └────────────────────────────────────┘  │
                    │     Secrets Manager    CloudWatch        │
                    └─────────────────────────────────────────┘
```

## Deploy to AWS

### 1. Install CDK Dependencies

```bash
cd infra
npm install
```

### 2. Bootstrap CDK (first time only)

```bash
cdk bootstrap aws://ACCOUNT-ID/REGION
```

### 3. Deploy All Stacks

```bash
npm run deploy
```

This deploys:
- `PostgresPerfLabNetwork` - VPC with subnets
- `PostgresPerfLabDatabase` - Aurora PostgreSQL Serverless v2
- `PostgresPerfLabApi` - ECS Fargate with ALB

### 4. Run Flyway Migrations

After deployment, run migrations against Aurora:

```bash
# Get DB endpoint from CDK output
DB_HOST=$(aws cloudformation describe-stacks \
  --stack-name PostgresPerfLabDatabase \
  --query 'Stacks[0].Outputs[?OutputKey==`DbEndpoint`].OutputValue' \
  --output text)

# Get credentials from Secrets Manager
DB_SECRET=$(aws secretsmanager get-secret-value \
  --secret-id postgres-perf-lab/db-credentials \
  --query SecretString --output text)

# Run Flyway
flyway -url=jdbc:postgresql://${DB_HOST}:5432/postgres_perf_lab \
       -user=$(echo $DB_SECRET | jq -r .username) \
       -password=$(echo $DB_SECRET | jq -r .password) \
       migrate
```

## Verify Deployment

```bash
# Get ALB URL from CDK output
ALB_URL=$(aws cloudformation describe-stacks \
  --stack-name PostgresPerfLabApi \
  --query 'Stacks[0].Outputs[?OutputKey==`ServiceUrl`].OutputValue' \
  --output text)

# Health check
curl ${ALB_URL}/health/ready
```

## Destroy Infrastructure

```bash
cd infra
npm run destroy
```

## Cost Estimate

| Component | Monthly Cost (us-east-1) |
|-----------|--------------------------|
| Aurora Serverless v2 (0.5-8 ACU) | $43 - $345 |
| Fargate (2 tasks, 0.5 vCPU, 1 GB) | ~$30 |
| ALB | ~$20 |
| NAT Gateway | ~$32 |
| **Total (min)** | **~$125/month** |
