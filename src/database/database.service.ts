import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Pool, PoolConfig, QueryResultRow, QueryResult } from 'pg';

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
    private pool: Pool;

    constructor(private readonly config: ConfigService) { }

    async onModuleInit(): Promise<void> {
        const poolConfig: PoolConfig = {
            host: this.config.get<string>('DATABASE_HOST', 'localhost'),
            port: this.config.get<number>('DATABASE_PORT', 5432),
            database: this.config.get<string>('DATABASE_NAME', 'postgres_perf_lab'),
            user: this.config.get<string>('DATABASE_USER', 'postgres'),
            password: this.config.get<string>('DATABASE_PASSWORD', 'postgres'),
            max: 20,
            idleTimeoutMillis: 30000,
            connectionTimeoutMillis: 5000,
            ssl: this.config.get<string>('DATABASE_SSL') === 'true'
                ? { rejectUnauthorized: true }
                : false,
        };

        this.pool = new Pool(poolConfig);

        // Test connection
        const client = await this.pool.connect();
        client.release();
    }

    async onModuleDestroy(): Promise<void> {
        await this.pool.end();
    }

    async query<T extends QueryResultRow = any>(
        text: string,
        params?: any[]
    ): Promise<QueryResult<T>> {
        return this.pool.query<T>(text, params);
    }

    async healthCheck(): Promise<boolean> {
        try {
            await this.pool.query('SELECT 1');
            return true;
        } catch {
            return false;
        }
    }

    getPool(): Pool {
        return this.pool;
    }
}
