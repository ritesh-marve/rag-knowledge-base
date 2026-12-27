import { closeDatabase } from '../db/index.js';
import { startOutboxRelay } from '../outbox/outbox.relay.js';
import { queueRedis } from '../queue/redis.js';
import { logger } from '../shared/logger.js';
import { createDocumentDeletionWorker } from './documentDeletion.worker.js';
import { createDocumentIngestionWorker } from './documentIngestion.worker.js';

const outboxRelay = startOutboxRelay();
const ingestionWorker = createDocumentIngestionWorker();
const deletionWorker = createDocumentDeletionWorker();

logger.info('Document workers and outbox relay started');

async function shutdown(signal: string) {
    logger.info({ signal }, 'Shutting down workers');
    try {
        await outboxRelay.stop();
        await Promise.all([ingestionWorker.close(), deletionWorker.close()]);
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
