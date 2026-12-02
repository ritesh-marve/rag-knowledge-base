import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import { pinoHttp } from 'pino-http';
import { logger } from '../shared/logger.js';
import { createHealthRouter } from './routes/health.js';

export function createApp() {
    const app = express();

    app.disable('x-powered-by');
    app.use(express.json({ limit: '1mb' }));

    app.use(
        pinoHttp({
            logger,
            genReqId: (req, res) => {
                const existingId = req.headers['x-request-id'];
                const id =
                    typeof existingId === 'string' && existingId.length > 0
                        ? existingId
                        : crypto.randomUUID();
                res.setHeader('x-request-id', id);
                return id;
            },
        }),
    );

    app.use(createHealthRouter());

    app.use((req, res) => {
        res.status(404).json({
            error: {
                code: 'NOT_FOUND',
                message: 'Route not found',
                requestId: req.id,
            },
        });
    });

    app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
        req.log.error({ err }, 'Unhandled request error');
        res.status(500).json({
            error: {
                code: 'INTERNAL_ERROR',
                message: 'An unexpected error occurred',
                requestId: req.id,
            },
        });
    });

    return app;
}