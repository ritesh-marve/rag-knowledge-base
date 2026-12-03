import { Router } from 'express';
import { checkDatabaseHealth } from '../../db/index.js';

export interface HealthRouterDeps {
    checkDatabaseHealth?: () => Promise<boolean>;
}

export function createHealthRouter(deps: HealthRouterDeps = {}): Router {
    const router = Router();
    const isDbHealthy = deps.checkDatabaseHealth ?? checkDatabaseHealth;

    router.get('/health', (_req, res) => {
        res.status(200).json({ status: 'ok', service: 'api' });
    });

    router.get('/health/live', (_req, res) => {
        res.status(200).json({ status: 'ok', service: 'api' });
    });

    router.get('/health/ready', async (_req, res) => {
        const dbOk = await isDbHealthy();
        const status = dbOk ? 'ok' : 'degraded';

        res.status(dbOk ? 200 : 503).json({
            status,
            checks: {
                database: dbOk ? 'ok' : 'unreachable',
                redis: 'not_configured',
            },
        });
    });

    return router;
}