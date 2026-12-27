import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { pinoHttp } from 'pino-http';
import { env } from '../config/env.js';
import { logger } from '../shared/logger.js';
import { createHealthRouter, type HealthRouterDeps } from './routes/health.js';
import { AppError } from '../shared/error.js';
import { createAuthMiddleware, type AuthMiddlewareDeps } from './middleware/auth.js';
import {
    createDocumentsRouter,
    type DocumentsRouterDeps,
} from './routes/documents.js';
import {
    createConversationsRouter,
    type ConversationsRouterDeps,
} from './routes/conversations.js';

export interface AppDeps extends HealthRouterDeps {
    auth?: AuthMiddlewareDeps;
    documents?: DocumentsRouterDeps;
    conversations?: ConversationsRouterDeps;
}

export function createApp(deps: AppDeps = {}) {
    const app = express();

    app.disable('x-powered-by');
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
    app.use(express.json({ limit: '1mb' }));

    const webDistDir = path.resolve(process.cwd(), 'web', 'dist');
    if (fs.existsSync(webDistDir)) {
        app.use(express.static(webDistDir));
    }

    app.use(createHealthRouter(deps));

    app.use('/api/v1', createAuthMiddleware(deps.auth));

    app.use(createDocumentsRouter(deps.documents));
    app.use(createConversationsRouter(deps.conversations));

    if (env.NODE_ENV !== 'test' && fs.existsSync(path.join(webDistDir, 'index.html'))) {
        app.get(/^(?!\/api(?:\/|$)|\/health(?:\/|$)).*/, (_req, res) => {
            res.sendFile(path.join(webDistDir, 'index.html'));
        });
    }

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
        if (err instanceof AppError) {
            res.status(err.statusCode).json({
                error: {
                    code: err.code,
                    message: err.message,
                    requestId: req.id,
                },
            });
            return;
        }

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