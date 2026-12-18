import { type Job, Worker } from 'bullmq';
import { createEmbeddingProvider } from '../ai/embedding-provider.factory.js';
import type { EmbeddingProvider } from '../ai/provider.types.js';
import { chunkExtractedUnits } from '../ingestion/chunker.js';
import { extractDocumentText } from '../ingestion/extractors/index.js';
import {
    claimDocumentForProcessing,
    createIngestionRun,
    finishIngestionRun,
    markDocumentFailed,
    resetDocumentToQueued,
    saveDocumentChunksAndMarkReady,
} from '../module/documents/document.repository.js';
import {
    DOCUMENT_INGESTION_QUEUE,
    type DocumentIngestionJob,
} from '../queue/documentIngestion.queue.js';
import { queueRedis } from '../queue/redis.js';
import { logger } from '../shared/logger.js';
import { downloadDocumentObject } from '../storage/storage.service.js';

export interface IngestionWorkerDeps {
    embeddingProvider?: EmbeddingProvider;
}

export async function processDocumentIngestionJob(
    job: Job<DocumentIngestionJob>,
    deps: IngestionWorkerDeps = {},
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

    const run = await createIngestionRun({
        documentId: document.id,
        jobId: job.id ?? 'unknown',
        attempt: job.attemptsMade + 1,
    });

    try {
        const fileBytes = await downloadDocumentObject(document.storageKey);
        const units = await extractDocumentText(document.contentType, fileBytes);
        const chunks = chunkExtractedUnits(units);

        if (chunks.length === 0) {
            throw new Error('Document produced zero chunks');
        }

        const embedder = deps.embeddingProvider ?? createEmbeddingProvider();
        const { vectors, model, totalTokens } = await embedder.embedTexts(
            chunks.map((c) => c.content),
        );

        if (vectors.length !== chunks.length) {
            throw new Error('Embedding count mismatch');
        }

        const chunksWithEmbeddings = chunks.map((chunk, index) => {
            const embedding = vectors[index];
            if (!embedding) {
                throw new Error(`Missing embedding at index ${index}`);
            }
            return { ...chunk, embedding };
        });

        const markedReady = await saveDocumentChunksAndMarkReady({
            documentId: document.id,
            workspaceId: document.workspaceId,
            chunks: chunksWithEmbeddings,
        });

        if (run) {
            await finishIngestionRun({ runId: run.id, status: 'succeeded' });
        }

        logger.info(
            {
                jobId: job.id,
                documentId: document.id,
                workspaceId: document.workspaceId,
                chunkCount: chunks.length,
                model,
                totalTokens,
                markedReady,
            },
            'Document ingested and marked ready',
        );
    } catch (err) {
        const maxAttempts = job.opts.attempts ?? 1;
        const isFinalAttempt = job.attemptsMade + 1 >= maxAttempts;

        if (isFinalAttempt) {
            await markDocumentFailed(document.id, document.workspaceId);
        } else {
            await resetDocumentToQueued(document.id, document.workspaceId);
        }

        if (run) {
            await finishIngestionRun({
                runId: run.id,
                status: 'failed',
                failureReason: err instanceof Error ? err.message : String(err),
            });
        }

        logger.error(
            {
                jobId: job.id,
                documentId: document.id,
                workspaceId: document.workspaceId,
                attemptsMade: job.attemptsMade,
                maxAttempts,
                isFinalAttempt,
                err,
            },
            'Document ingestion attempt failed',
        );

        throw err;
    }
}

export function createDocumentIngestionWorker(deps: IngestionWorkerDeps = {}) {
    const worker = new Worker<DocumentIngestionJob>(
        DOCUMENT_INGESTION_QUEUE,
        (job) => processDocumentIngestionJob(job, deps),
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