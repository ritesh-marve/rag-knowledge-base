import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/queue/documentIngestion.queue.js', () => ({
    documentIngestionQueue: { add: vi.fn() },
}));

vi.mock('../src/queue/documentDeletion.queue.js', () => ({
    documentDeletionQueue: { add: vi.fn() },
}));

vi.mock('../src/shared/logger.js', () => ({
    logger: {
        info: vi.fn(),
        error: vi.fn(),
    },
}));

import { relayPendingOutboxBatch } from '../src/outbox/outbox.relay.js';

const WORKSPACE_ID = '11111111-1111-4111-8111-111111111111';
const DOC_1 = '22222222-2222-4222-8222-222222222222';
const DOC_2 = '33333333-3333-4333-8333-333333333333';

describe('relayPendingOutboxBatch', () => {
    it('publishes ingestion and deletion events with dedupeKey and marks them published', async () => {
        const enqueueIngestion = vi.fn().mockResolvedValue(undefined);
        const enqueueDeletion = vi.fn().mockResolvedValue(undefined);
        const markPublished = vi.fn().mockResolvedValue(undefined);
        const markFailed = vi.fn().mockResolvedValue(undefined);

        const count = await relayPendingOutboxBatch({
            claimEvents: vi.fn().mockResolvedValue([
                {
                    id: 'evt-1',
                    eventType: 'document.ingest',
                    dedupeKey: `ingest-${DOC_1}`,
                    payload: { documentId: DOC_1, workspaceId: WORKSPACE_ID },
                    attempts: 0,
                },
                {
                    id: 'evt-2',
                    eventType: 'document.delete',
                    dedupeKey: `delete-${DOC_2}`,
                    payload: { documentId: DOC_2, workspaceId: WORKSPACE_ID },
                    attempts: 0,
                },
            ]),
            enqueueIngestion,
            enqueueDeletion,
            markPublished,
            markFailed,
        });

        expect(count).toBe(2);
        expect(enqueueIngestion).toHaveBeenCalledWith(
            { documentId: DOC_1, workspaceId: WORKSPACE_ID },
            `ingest-${DOC_1}`,
        );
        expect(enqueueDeletion).toHaveBeenCalledWith(
            { documentId: DOC_2, workspaceId: WORKSPACE_ID },
            `delete-${DOC_2}`,
        );
        expect(markPublished).toHaveBeenCalledTimes(1);
        expect(markPublished).toHaveBeenCalledWith(['evt-1', 'evt-2']);
        expect(markFailed).not.toHaveBeenCalled();
    });

    it('marks failed events for backoff without blocking remaining events in the batch', async () => {
        const enqueueIngestion = vi
            .fn()
            .mockRejectedValueOnce(new Error('Redis connection lost'))
            .mockResolvedValueOnce(undefined);
        const markPublished = vi.fn().mockResolvedValue(undefined);
        const markFailed = vi.fn().mockResolvedValue(undefined);

        const count = await relayPendingOutboxBatch({
            claimEvents: vi.fn().mockResolvedValue([
                {
                    id: 'evt-fail',
                    eventType: 'document.ingest',
                    dedupeKey: `ingest-${DOC_1}`,
                    payload: { documentId: DOC_1, workspaceId: WORKSPACE_ID },
                    attempts: 2,
                },
                {
                    id: 'evt-ok',
                    eventType: 'document.ingest',
                    dedupeKey: `ingest-${DOC_2}`,
                    payload: { documentId: DOC_2, workspaceId: WORKSPACE_ID },
                    attempts: 0,
                },
            ]),
            enqueueIngestion,
            markPublished,
            markFailed,
        });

        expect(count).toBe(2);
        expect(markFailed).toHaveBeenCalledWith(
            'evt-fail',
            3,
            'Redis connection lost',
        );
        expect(markPublished).toHaveBeenCalledTimes(1);
        expect(markPublished).toHaveBeenCalledWith(['evt-ok']);
    });
});
