import { type Job, Worker } from 'bullmq';
import {
    deleteDocumentRecord,
    findDocumentForDeletion,
} from '../module/documents/document.repository.js';
import {
    DOCUMENT_DELETION_QUEUE,
    type DocumentDeletionJob,
} from '../queue/documentDeletion.queue.js';
import { queueRedis } from '../queue/redis.js';
import { logger } from '../shared/logger.js';
import { deleteDocumentObject } from '../storage/storage.service.js';

export async function processDocumentDeletionJob(
    job: Job<DocumentDeletionJob>,
): Promise<void> {
    const { documentId, workspaceId } = job.data;

    const document = await findDocumentForDeletion(documentId, workspaceId);

    if (!document) {
        logger.info(
            { jobId: job.id, documentId, workspaceId },
            'Document is not awaiting deletion; skipping cleanup job',
        );
        return;
    }

    await deleteDocumentObject(document.storageKey);

    const deleted = await deleteDocumentRecord(documentId, workspaceId);

    logger.info(
        {
            jobId: job.id,
            documentId: document.id,
            workspaceId: document.workspaceId,
            deleted: Boolean(deleted),
        },
        'Document deletion cleanup completed',
    );
}

export function createDocumentDeletionWorker() {
    const worker = new Worker<DocumentDeletionJob>(
        DOCUMENT_DELETION_QUEUE,
        processDocumentDeletionJob,
        {
            connection: queueRedis,
            concurrency: 2,
        },
    );

    worker.on('completed', (job) => {
        logger.info(
            { jobId: job.id, documentId: job.data.documentId },
            'Deletion job completed',
        );
    });

    worker.on('failed', (job, err) => {
        logger.error(
            {
                jobId: job?.id,
                documentId: job?.data.documentId,
                attempt: job?.attemptsMade,
                err,
            },
            'Deletion job failed',
        );
    });

    return worker;
}