# Security Best Practices

## Authentication Overview

| Component | Local | Production |
|-----------|-------|------------|
| **API Authentication** | JWT + Passport.js | Auth0 (service-to-service) |
| **Flyway Migrations** | Local PostgreSQL credentials | AWS Secrets Manager |
| **Database Connections** | Username/password in `.env.local` | IAM or Secrets Manager |

## Local Development: JWT + Passport.js

For local development and testing, use JWT with Passport.js:

```typescript
// src/auth/auth.module.ts
@Module({
  imports: [
    JwtModule.registerAsync({
      useFactory: (config: ConfigService) => ({
        secret: config.get('JWT_SECRET'),
        signOptions: {
          expiresIn: config.get('JWT_EXPIRES_IN', '15m'),
          algorithm: 'HS256',
        },
      }),
      inject: [ConfigService],
    }),
    PassportModule.register({ defaultStrategy: 'jwt' }),
  ],
})
export class AuthModule {}
```

### JWT Strategy

```typescript
// src/auth/jwt.strategy.ts
@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(config: ConfigService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.get('JWT_SECRET'),
    });
  }

  async validate(payload: JwtPayload) {
    return { userId: payload.sub, username: payload.username };
  }
}
```

## Production: Auth0 Service-to-Service

In production, internal applications authenticate using Auth0 machine-to-machine (M2M) credentials:

```typescript
// src/auth/auth0.strategy.ts
@Injectable()
export class Auth0Strategy extends PassportStrategy(Strategy, 'auth0') {
  constructor(config: ConfigService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      issuer: `https://${config.get('AUTH0_DOMAIN')}/`,
      audience: config.get('AUTH0_AUDIENCE'),
      algorithms: ['RS256'],
      secretOrKeyProvider: passportJwtSecret({
        cache: true,
        jwksUri: `https://${config.get('AUTH0_DOMAIN')}/.well-known/jwks.json`,
      }),
    });
  }

  async validate(payload: Auth0Payload) {
    return { 
      serviceId: payload.sub,
      permissions: payload.permissions,
    };
  }
}
```

### Auth0 Environment Variables (Production)

```env
AUTH0_DOMAIN=your-tenant.auth0.com
AUTH0_AUDIENCE=https://api.postgres-perf-lab.internal
AUTH0_CLIENT_ID=<from-secrets-manager>
AUTH0_CLIENT_SECRET=<from-secrets-manager>
```

## Flyway Database Credentials

Flyway migrations use database credentials directly (not JWT/Auth0):

### Local

```properties
# flyway.local.conf
flyway.url=jdbc:postgresql://localhost:5432/postgres_perf_lab
flyway.user=postgres
flyway.password=postgres
```

### Production

Database credentials are injected from AWS Secrets Manager:

```bash
flyway -url=jdbc:postgresql://${DB_HOST}:5432/${DB_NAME} \
       -user=${DB_USER} \
       -password=${DB_PASSWORD} \
       migrate
```

## Authorization

### Role-Based Access Control (RBAC)

```typescript
// src/auth/roles.decorator.ts
@SetMetadata('roles', roles)
export const Roles = (...roles: Role[]) => SetMetadata('roles', roles);

// src/auth/roles.guard.ts
@Injectable()
export class RolesGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const roles = this.reflector.get<Role[]>('roles', context.getHandler());
    const { user } = context.switchToHttp().getRequest();
    return roles.some((role) => user.roles?.includes(role));
  }
}
```

### Usage

```typescript
@Get('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.Admin)
adminOnly() {
  return { message: 'Admin access granted' };
}
```

## Database Security

### Parameterized Queries

Always use parameterized queries to prevent SQL injection:

```typescript
// SAFE - parameterized
const result = await this.pool.query(
  'SELECT * FROM users WHERE id = $1',
  [userId]
);

// UNSAFE - string interpolation
const result = await this.pool.query(
  `SELECT * FROM users WHERE id = ${userId}`
);
```

### Connection Encryption

```typescript
// src/database/database.config.ts
const poolConfig: PoolConfig = {
  host: process.env.DATABASE_HOST,
  port: parseInt(process.env.DATABASE_PORT),
  ssl: process.env.NODE_ENV === 'production' 
    ? { rejectUnauthorized: true }
    : false,
};
```

### Least Privilege

Create separate database users for different operations:

```sql
-- Read-only user for reporting
CREATE USER reporting WITH PASSWORD '<secure>';
GRANT SELECT ON ALL TABLES IN SCHEMA public TO reporting;

-- Application user
CREATE USER app_user WITH PASSWORD '<secure>';
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_user;
```

## Secrets Management

### AWS Secrets Manager

Store sensitive configuration in Secrets Manager:

```typescript
// src/config/secrets.service.ts
@Injectable()
export class SecretsService {
  private client = new SecretsManagerClient({});

  async getSecret(secretId: string): Promise<string> {
    const command = new GetSecretValueCommand({ SecretId: secretId });
    const response = await this.client.send(command);
    return response.SecretString;
  }
}
```

### ECS Task Definition

```json
{
  "secrets": [
    {
      "name": "DATABASE_PASSWORD",
      "valueFrom": "arn:aws:secretsmanager:us-east-1:123456789:secret:db-password"
    },
    {
      "name": "JWT_SECRET", 
      "valueFrom": "arn:aws:secretsmanager:us-east-1:123456789:secret:jwt-secret"
    }
  ]
}
```

## Input Validation

### DTOs with class-validator

```typescript
// src/users/dto/create-user.dto.ts
export class CreateUserDto {
  @IsString()
  @MinLength(3)
  @MaxLength(50)
  username: string;

  @IsEmail()
  email: string;

  @IsString()
  @MinLength(8)
  @Matches(/^(?=.*[A-Za-z])(?=.*\d)[A-Za-z\d@$!%*#?&]/, {
    message: 'Password must contain letters and numbers',
  })
  password: string;
}
```

### Global Validation Pipe

```typescript
// src/main.ts
app.useGlobalPipes(
  new ValidationPipe({
    whitelist: true,        // Strip unknown properties
    forbidNonWhitelisted: true,  // Throw on unknown properties
    transform: true,        // Auto-transform types
  }),
);
```

## Rate Limiting

### Throttler Configuration

```typescript
// src/app.module.ts
@Module({
  imports: [
    ThrottlerModule.forRoot({
      ttl: 60,      // Time window in seconds
      limit: 100,   // Max requests per window
    }),
  ],
})
export class AppModule {}
```

### Per-Route Limiting

```typescript
@Get('sensitive')
@Throttle(10, 60)  // 10 requests per 60 seconds
sensitiveEndpoint() {
  return { data: 'rate limited' };
}
```

## CORS Configuration

```typescript
// src/main.ts
app.enableCors({
  origin: process.env.ALLOWED_ORIGINS?.split(',') || [],
  methods: ['GET', 'POST', 'PUT', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  credentials: true,
});
```

## Security Headers

```typescript
// src/main.ts
import helmet from 'helmet';

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
    },
  },
  hsts: {
    maxAge: 31536000,
    includeSubDomains: true,
  },
}));
```

## Dependency Auditing

### Regular Audits

```bash
# Check for vulnerabilities
npm audit

# Fix automatically where possible
npm audit fix

# Generate report
npm audit --json > audit-report.json
```

### CI/CD Integration

```yaml
# .github/workflows/security.yml
security-scan:
  runs-on: ubuntu-latest
  steps:
    - uses: actions/checkout@v4
    - run: npm ci
    - run: npm audit --audit-level=high
```

## Security Checklist

- JWT with short expiry
- RBAC implemented
- Parameterized queries only
- SSL/TLS for database
- Secrets in Secrets Manager
- Input validation on all endpoints
- Rate limiting enabled
- CORS configured
- Security headers (Helmet)
- Dependency auditing in CI
