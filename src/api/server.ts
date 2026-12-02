import { env } from '../config/env.js';
import { logger } from '../shared/logger.js';
import { createApp } from './app.js';

const app = createApp();

const server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, 'API server listening');
});

function shutdown(signal: string) {
    logger.info({ signal }, 'Shutting down API server');
    server.close((err) => {
        if (err) {
            logger.error({ err }, 'Error during server shutdown');
            process.exit(1);
        }
        process.exit(0);
    });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));