import { Router } from 'express';

export function createHealthRouter(): Router {
    const router = Router();

    router.get('/health', (_req, res) => {
        res.status(200).json({ status: 'ok', service: 'api' });
    });

    router.get('/health/live', (_req, res) => {
        res.status(200).json({ status: 'ok', service: 'api' });
    });

    router.get('/health/ready', (_req, res) => {
        res.status(200).json({
            status: 'ok',
            checks: {
                database: 'not_configured',
                redis: 'not_configured',
            },
        });
    });

    return router;
}