import { type Job } from 'bullmq';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/module/documents/document.repository.js', () => ({
    claimDocumentForProcessing: vi.fn(),
    createIngestionRun: vi.fn(),
    finishIngestionRun: vi.fn(),
    markDocumentFailed: vi.fn(),
    resetDocumentToQueued: vi.fn(),
    saveDocumentChunksAndMarkReady: vi.fn(),
}));

vi.mock('../src/storage/storage.service.js', () => ({
    downloadDocumentObject: vi.fn(),
}));

vi.mock('../src/ai/embedding-provider.factory.js', () => ({
    createEmbeddingProvider: vi.fn(),
}));

vi.mock('../src/queue/documentIngestion.queue.js', () => ({
    DOCUMENT_INGESTION_QUEUE: 'document-ingestion',
}));

vi.mock('../src/queue/redis.js', () => ({
    queueRedis: {},
}));

vi.mock('../src/shared/logger.js', () => ({
    logger: {
        info: vi.fn(),
        error: vi.fn(),
    },
}));

import type { EmbeddingProvider } from '../src/ai/provider.types.js';
import * as repo from '../src/module/documents/document.repository.js';
import type { DocumentIngestionJob } from '../src/queue/documentIngestion.queue.js';
import * as storage from '../src/storage/storage.service.js';
import { processDocumentIngestionJob } from '../src/worker/documentIngestion.worker.js';

const WORKSPACE_ID = '11111111-1111-4111-8111-111111111111';
const DOCUMENT_ID = '22222222-2222-4222-8222-222222222222';

function makeJob(attemptsMade: number): Job<DocumentIngestionJob> {
    return {
        id: 'job-1',
        data: {
            documentId: DOCUMENT_ID,
            workspaceId: WORKSPACE_ID,
        },
        attemptsMade,
        opts: { attempts: 3 },
    } as unknown as Job<DocumentIngestionJob>;
}

const failingEmbeddingProvider: EmbeddingProvider = {
    embedTexts: vi.fn().mockRejectedValue(new Error('embedding failed')),
    embedQuery: vi.fn().mockRejectedValue(new Error('embedding failed')),
};

const succeedingEmbeddingProvider: EmbeddingProvider = {
    embedTexts: vi.fn().mockResolvedValue({
        vectors: [[0.1, 0.2, 0.3]],
        model: 'fake-model',
        totalTokens: 2,
    }),
    embedQuery: vi.fn().mockResolvedValue([0.1, 0.2, 0.3]),
};

describe('processDocumentIngestionJob failure handling', () => {
    beforeEach(() => {
        vi.clearAllMocks();

        vi.mocked(repo.claimDocumentForProcessing).mockResolvedValue({
            id: DOCUMENT_ID,
            workspaceId: WORKSPACE_ID,
            originalFilename: 'handbook.md',
            contentType: 'text/plain',
            sizeBytes: 11,
            storageKey: 'workspaces/test/handbook.md',
            status: 'processing',
        } as never);

        vi.mocked(repo.createIngestionRun).mockResolvedValue({ id: 'run-1' } as never);
        vi.mocked(repo.finishIngestionRun).mockResolvedValue({ id: 'run-1' } as never);

        vi.mocked(storage.downloadDocumentObject).mockResolvedValue(
            new TextEncoder().encode('hello world'),
        );
    });

    it('reset to queued when attempts remain', async () => {
        const job = makeJob(0);

        await expect(
            processDocumentIngestionJob(job, {
                embeddingProvider: failingEmbeddingProvider,
            }),
        ).rejects.toThrow('embedding failed');

        expect(repo.resetDocumentToQueued).toHaveBeenCalledWith(
            DOCUMENT_ID,
            WORKSPACE_ID,
        );
        expect(repo.markDocumentFailed).not.toHaveBeenCalled();
    });

    it('marks failed on the final attempt', async () => {
        const job = makeJob(2);

        await expect(
            processDocumentIngestionJob(job, {
                embeddingProvider: failingEmbeddingProvider,
            }),
        ).rejects.toThrow('embedding failed');

        expect(repo.markDocumentFailed).toHaveBeenCalledWith(
            DOCUMENT_ID,
            WORKSPACE_ID,
        );
        expect(repo.resetDocumentToQueued).not.toHaveBeenCalled();
        expect(repo.finishIngestionRun).toHaveBeenCalledWith({
            runId: 'run-1',
            status: 'failed',
            failureReason: 'embedding failed',
        });
    });

    it('saves chunks and completes on success', async () => {
        vi.mocked(repo.saveDocumentChunksAndMarkReady).mockResolvedValue(true);

        await processDocumentIngestionJob(makeJob(0), {
            embeddingProvider: succeedingEmbeddingProvider,
        });

        expect(repo.saveDocumentChunksAndMarkReady).toHaveBeenCalledWith({
            documentId: DOCUMENT_ID,
            workspaceId: WORKSPACE_ID,
            chunks: [
                expect.objectContaining({
                    content: 'hello world',
                    embedding: [0.1, 0.2, 0.3],
                }),
            ],
        });
        expect(repo.markDocumentFailed).not.toHaveBeenCalled();
        expect(repo.resetDocumentToQueued).not.toHaveBeenCalled();
        expect(repo.createIngestionRun).toHaveBeenCalledWith({
            documentId: DOCUMENT_ID,
            jobId: 'job-1',
            attempt: 1,
        });
        expect(repo.finishIngestionRun).toHaveBeenCalledWith({
            runId: 'run-1',
            status: 'succeeded',
        });
    });

    it('skips work when document cannot be claimed', async () => {
        vi.mocked(repo.claimDocumentForProcessing).mockResolvedValue(null as never);

        await processDocumentIngestionJob(makeJob(0), {
            embeddingProvider: succeedingEmbeddingProvider,
        });

        expect(storage.downloadDocumentObject).not.toHaveBeenCalled();
        expect(repo.saveDocumentChunksAndMarkReady).not.toHaveBeenCalled();
    });
});