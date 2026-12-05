import { Queue } from 'bullmq';
import { queueRedis } from './redis.js';

export interface DocumentIngestionJob {
    documentId: string;
    workspaceId: string;
}

export const DOCUMENT_INGESTION_QUEUE = 'document-ingestion';

export const documentIngestionQueue = new Queue<DocumentIngestionJob>(
    DOCUMENT_INGESTION_QUEUE,
    {
        connection: queueRedis,
        defaultJobOptions: {
            attempts: 3,
            backoff: {
                type: 'exponential',
                delay: 1_000,
            },
            removeOnComplete: 1_000,
            removeOnFail: 5_000,
        },
    },
);