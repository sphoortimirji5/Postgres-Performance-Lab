# Local Development Guide

## Prerequisites

| Tool | Version | Purpose |
|------|---------|---------|
| Node.js | 20.x LTS | Runtime |
| Docker | 24.x+ | Local PostgreSQL |
| Flyway CLI | 10.x | Database migrations |
| PostgreSQL Client | 15.x | `psql` for debugging |

## Environment Setup

Create `.env.local` from the template:

```bash
cp .env.example .env.local
```

Required variables:

```env
# Application
NODE_ENV=development
PORT=3000

# Database
DATABASE_HOST=localhost
DATABASE_PORT=5432
DATABASE_NAME=postgres_perf_lab
DATABASE_USER=postgres
DATABASE_PASSWORD=postgres
DATABASE_SSL=false

# JWT
JWT_SECRET=local-dev-secret-change-in-production
JWT_EXPIRES_IN=1h

# Logging
LOG_LEVEL=debug
LOG_PRETTY=true
```

## Database Setup

### Start Local PostgreSQL

```bash
docker-compose up -d postgres
```

The `docker-compose.yml` provides:

```yaml
services:
  postgres:
    image: postgres:15-alpine
    ports:
      - "5432:5432"
    environment:
      POSTGRES_DB: postgres_perf_lab
      POSTGRES_USER: postgres
      POSTGRES_PASSWORD: postgres
    volumes:
      - postgres_data:/var/lib/postgresql/data
```

### Verify Connection

```bash
psql -h localhost -U postgres -d postgres_perf_lab -c "SELECT version();"
```

## Running Migrations

### Using Flyway CLI

```bash
# Run all pending migrations
flyway -configFiles=flyway.local.conf migrate

# Check migration status
flyway -configFiles=flyway.local.conf info

# Validate migrations
flyway -configFiles=flyway.local.conf validate
```

### Using npm Scripts

```bash
npm run migrate        # Run migrations
npm run migrate:info   # Show migration status
npm run migrate:clean  # Reset database (dev only)
```

## Running the Application

### Development Mode (Hot Reload)

```bash
npm run start:dev
```

### Debug Mode

```bash
npm run start:debug
```

### Production Build (Local Testing)

```bash
npm run build
npm run start:prod
```

## Seeding Test Data

```bash
# Run seed script
npm run seed

# Or manually via psql
psql -h localhost -U postgres -d postgres_perf_lab -f scripts/seed.sql
```

## Debugging

### VS Code Launch Configuration

Add to `.vscode/launch.json`:

```json
{
  "version": "0.2.0",
  "configurations": [
    {
      "type": "node",
      "request": "attach",
      "name": "Attach NestJS",
      "port": 9229,
      "restart": true
    }
  ]
}
```

### Database Query Logging

Enable query logging in development:

```env
DATABASE_LOGGING=true
```

## API Testing

### Health Check

```bash
curl http://localhost:3000/health
```

### Authenticated Request

```bash
# Get JWT token
TOKEN=$(curl -s -X POST http://localhost:3000/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"test","password":"test"}' | jq -r '.access_token')

# Use token
curl http://localhost:3000/api/protected \
  -H "Authorization: Bearer $TOKEN"
```

## Troubleshooting

| Issue | Solution |
|-------|----------|
| Port 5432 in use | `docker-compose down` or `lsof -i :5432` |
| Connection refused | Verify Docker is running: `docker ps` |
| Migration failure | Check Flyway logs: `flyway -configFiles=flyway.local.conf info` |
| JWT invalid | Regenerate token or check `JWT_SECRET` matches |
