import { Controller, Get } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';

@Controller('health')
export class HealthController {
    constructor(private readonly db: DatabaseService) { }

    @Get('live')
    liveness() {
        return {
            status: 'ok',
            timestamp: new Date().toISOString(),
        };
    }

    @Get('ready')
    async readiness() {
        const dbHealthy = await this.db.healthCheck();

        return {
            status: dbHealthy ? 'ok' : 'degraded',
            timestamp: new Date().toISOString(),
            checks: {
                database: dbHealthy ? 'connected' : 'disconnected',
            },
        };
    }
}
