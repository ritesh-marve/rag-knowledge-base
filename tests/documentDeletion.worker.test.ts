import { type Job } from 'bullmq';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/module/documents/document.repository.js', () => ({
    findDocumentForDeletion: vi.fn(),
    deleteDocumentRecord: vi.fn(),
}));

vi.mock('../src/storage/storage.service.js', () => ({
    deleteDocumentObject: vi.fn(),
}));

vi.mock('../src/queue/documentDeletion.queue.js', () => ({
    DOCUMENT_DELETION_QUEUE: 'document-deletion',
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

import * as repo from '../src/module/documents/document.repository.js';
import type { DocumentDeletionJob } from '../src/queue/documentDeletion.queue.js';
import * as storage from '../src/storage/storage.service.js';
import { processDocumentDeletionJob } from '../src/worker/documentDeletion.worker.js';

const WORKSPACE_ID = '11111111-1111-4111-8111-111111111111';
const DOCUMENT_ID = '22222222-2222-4222-8222-222222222222';
const STORAGE_KEY = 'workspaces/test/handbook.md';

function makeJob(): Job<DocumentDeletionJob> {
    return {
        id: 'job-1',
        data: {
            documentId: DOCUMENT_ID,
            workspaceId: WORKSPACE_ID,
        },
        attemptsMade: 0,
        opts: { attempts: 3 },
    } as unknown as Job<DocumentDeletionJob>;
}

describe('processDocumentDeletionJob', () => {
    beforeEach(() => {
        vi.clearAllMocks();

        vi.mocked(repo.findDocumentForDeletion).mockResolvedValue({
            id: DOCUMENT_ID,
            workspaceId: WORKSPACE_ID,
            storageKey: STORAGE_KEY,
            status: 'deleting',
        } as never);

        vi.mocked(repo.deleteDocumentRecord).mockResolvedValue({
            id: DOCUMENT_ID,
        } as never);
    });

    it('deletes storage object before database record', async () => {
        await processDocumentDeletionJob(makeJob());

        expect(storage.deleteDocumentObject).toHaveBeenCalledWith(STORAGE_KEY);
        expect(repo.deleteDocumentRecord).toHaveBeenCalledWith(
            DOCUMENT_ID,
            WORKSPACE_ID,
        );

        const storageOrder =
            vi.mocked(storage.deleteDocumentObject).mock.invocationCallOrder[0];
        const recordOrder =
            vi.mocked(repo.deleteDocumentRecord).mock.invocationCallOrder[0];

        expect(storageOrder).toBeLessThan(recordOrder ?? 0);
    });

    it('skips cleanup when document is not awaiting deletion', async () => {
        vi.mocked(repo.findDocumentForDeletion).mockResolvedValue(null as never);

        await processDocumentDeletionJob(makeJob());

        expect(storage.deleteDocumentObject).not.toHaveBeenCalled();
        expect(repo.deleteDocumentRecord).not.toHaveBeenCalled();
    });
});