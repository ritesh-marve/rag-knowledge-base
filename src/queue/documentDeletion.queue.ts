import { Queue } from 'bullmq';
import { queueRedis } from './redis.js';

export interface DocumentDeletionJob {
    documentId: string;
    workspaceId: string;
}

export const DOCUMENT_DELETION_QUEUE = 'document-deletion';

export const documentDeletionQueue = new Queue<DocumentDeletionJob>(
    DOCUMENT_DELETION_QUEUE,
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