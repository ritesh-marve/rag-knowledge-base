import { type Job, Worker } from 'bullmq';
import { claimDocumentForProcessing } from '../module/documents/document.repository.js';
import {
    DOCUMENT_INGESTION_QUEUE,
    type DocumentIngestionJob,
} from '../queue/documentIngestion.queue.js';
import { queueRedis } from '../queue/redis.js';
import { logger } from '../shared/logger.js';

export async function processDocumentIngestionJob(
    job: Job<DocumentIngestionJob>,
): Promise<void> {
    const { documentId, workspaceId } = job.data;

    const document = await claimDocumentForProcessing(documentId, workspaceId);
    if (!document) {
        logger.info(
            { jobId: job.id, documentId, workspaceId },
            'Document is not in queued state; skipping job',
        );
        return;
    }

    logger.info(
        {
            jobId: job.id,
            documentId: document.id,
            workspaceId: document.workspaceId,
            contentType: document.contentType,
        },
        'Claimed document for ingestion',
    );

    // Steps 4-7 will go here:
    // download -> extract -> chunk -> embed -> store vectors -> mark ready
}

export function createDocumentIngestionWorker() {
    const worker = new Worker<DocumentIngestionJob>(
        DOCUMENT_INGESTION_QUEUE,
        processDocumentIngestionJob,
        {
            connection: queueRedis,
            concurrency: 2,
        },
    );

    worker.on('completed', (job) => {
        logger.info(
            { jobId: job.id, documentId: job.data.documentId },
            'Ingestion job completed',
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
            'Ingestion job failed',
        );
    });

    return worker;
}