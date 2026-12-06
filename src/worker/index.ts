import { closeDatabase } from '../db/index.js';
import { queueRedis } from '../queue/redis.js';
import { logger } from '../shared/logger.js';
import { createDocumentIngestionWorker } from './documentIngestion.worker.js';

const worker = createDocumentIngestionWorker();

logger.info('Document ingestion worker started');

async function shutdown(signal: string) {
    logger.info({ signal }, 'Shutting down worker');
    try {
        await worker.close();
        await queueRedis.quit();
        await closeDatabase();
        process.exit(0);
    } catch (err) {
        logger.error({ err }, 'Error during worker shutdown');
        process.exit(1);
    }
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));