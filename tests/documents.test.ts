import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/module/documents/document.repository.js', () => ({
    countActiveDocuments: vi.fn(),
    insertDocument: vi.fn(),
    findDocumentInWorkspace: vi.fn(),
    markDocumentQueued: vi.fn(),
    listWorkspaceDocuments: vi.fn(),
    findSafeDocumentInWorkspace: vi.fn(),
    markDocumentDeleting: vi.fn(),
}));

vi.mock('../src/storage/storage.service.js', () => ({
    createDocumentSignedDownload: vi.fn(),
    createDocumentSignedUpload: vi.fn(),
    documentObjectExists: vi.fn(),
}));

vi.mock('../src/queue/documentIngestion.queue.js', () => ({
    documentIngestionQueue: { add: vi.fn() },
}));

vi.mock('../src/queue/documentIngestion.queue.js', () => ({
    documentIngestionQueue: { add: vi.fn() },
}));

vi.mock('../src/queue/documentDeletion.queue.js', () => ({
    documentDeletionQueue: { add: vi.fn() },
}));

import type { RateLimitOptions } from '../src/api/middleware/rate-limit.js';
import { createApp } from '../src/api/app.js';


import * as repo from '../src/module/documents/document.repository.js';
import * as storage from '../src/storage/storage.service.js';

const WORKSPACE_A = '11111111-1111-4111-8111-111111111111';
const DOC_ID = '22222222-2222-4222-8222-222222222222';

function makeMemoryRateLimitStore() {
    const counts = new Map<string, number>();
    return {
        async increment(key: string) {
            const next = (counts.get(key) ?? 0) + 1;
            counts.set(key, next);
            return next;
        },
    };
}

function makeTestApp(rateLimit?: RateLimitOptions) {
    return createApp({
        checkDatabaseHealth: async () => true,
        documents: {
            rateLimit: rateLimit ?? { store: makeMemoryRateLimitStore() },
        },
        auth: {
            verifyToken: async (token) => {
                if (token === 'owner-token') {
                    return { clerkUserId: 'user_1', clerkOrgId: 'org_a', orgRole: 'org:admin' };
                }
                if (token === 'member-token') {
                    return { clerkUserId: 'user_2', clerkOrgId: 'org_a', orgRole: 'org:member' };
                }
                throw new Error('bad token');
            },
            resolveWorkspace: async () => WORKSPACE_A,
        },
    });
}

describe('Documents API', () => {
    const app = makeTestApp();

    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('rejects unauthenticated requests with 401', async () => {
        const res = await request(app).get('/api/v1/documents');
        expect(res.status).toBe(401);
        expect(res.body.error.code).toBe('UNAUTHENTICATED');
    });

    it('blocks members from creating upload intents (403)', async () => {
        const res = await request(app)
            .post('/api/v1/documents/upload-intents')
            .set('Authorization', 'Bearer member-token')
            .send({
                filename: 'policy.pdf',
                contentType: 'application/pdf',
                sizeBytes: 1024,
            });

        expect(res.status).toBe(403);
        expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('blocks members from deleting documents (403)', async () => {
        const res = await request(app)
            .delete(`/api/v1/documents/${DOC_ID}`)
            .set('Authorization', 'Bearer member-token');

        expect(res.status).toBe(403);
        expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('rejects files larger than 5 MB (400)', async () => {
        const res = await request(app)
            .post('/api/v1/documents/upload-intents')
            .set('Authorization', 'Bearer owner-token')
            .send({
                filename: 'huge.pdf',
                contentType: 'application/pdf',
                sizeBytes: 6 * 1024 * 1024,
            });

        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('rejects when workspace has 50 active documents (409)', async () => {
        vi.mocked(repo.countActiveDocuments).mockResolvedValue(50);

        const res = await request(app)
            .post('/api/v1/documents/upload-intents')
            .set('Authorization', 'Bearer owner-token')
            .send({
                filename: 'handbook.md',
                contentType: 'text/markdown',
                sizeBytes: 512,
            });

        expect(res.status).toBe(409);
        expect(res.body.error.code).toBe('DOCUMENT_LIMIT_REACHED');
    });

    it('allows owner to create an upload intent (201)', async () => {
        vi.mocked(repo.countActiveDocuments).mockResolvedValue(2);
        vi.mocked(storage.createDocumentSignedUpload).mockResolvedValue({
            bucket: 'documents',
            path: `workspaces/${WORKSPACE_A}/documents/${DOC_ID}`,
            token: 'signed-token',
        });
        vi.mocked(repo.insertDocument).mockResolvedValue({
            id: DOC_ID,
            status: 'pending_upload',
        });

        const res = await request(app)
            .post('/api/v1/documents/upload-intents')
            .set('Authorization', 'Bearer owner-token')
            .send({
                filename: 'handbook.md',
                contentType: 'text/markdown',
                sizeBytes: 512,
            });

        expect(res.status).toBe(201);
        expect(res.body).toEqual({
            documentId: DOC_ID,
            status: 'pending_upload',
            upload: {
                bucket: 'documents',
                path: `workspaces/${WORKSPACE_A}/documents/${DOC_ID}`,
                token: 'signed-token',
            },
        });
    });

    it('returns 404 when document is not in the caller workspace', async () => {
        vi.mocked(repo.findSafeDocumentInWorkspace).mockResolvedValue(null as never);

        const res = await request(app)
            .get(`/api/v1/documents/${DOC_ID}`)
            .set('Authorization', 'Bearer member-token');

        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe('DOCUMENT_NOT_FOUND');
        expect(repo.findSafeDocumentInWorkspace).toHaveBeenCalledWith(DOC_ID, WORKSPACE_A);
    });

    it('returns 429 RATE_LIMITED when upload rate limit is exceeded', async () => {
        const limitedApp = makeTestApp({
            maxRequests: 1,
            windowSeconds: 60,
            store: makeMemoryRateLimitStore(),
        });

        vi.mocked(repo.countActiveDocuments).mockResolvedValue(0);
        vi.mocked(storage.createDocumentSignedUpload).mockResolvedValue({
            bucket: 'documents',
            path: `workspaces/${WORKSPACE_A}/documents/${DOC_ID}`,
            token: 'signed-token',
        });
        vi.mocked(repo.insertDocument).mockResolvedValue({
            id: DOC_ID,
            status: 'pending_upload',
        });

        const first = await request(limitedApp)
            .post('/api/v1/documents/upload-intents')
            .set('Authorization', 'Bearer owner-token')
            .send({
                filename: 'handbook.md',
                contentType: 'text/markdown',
                sizeBytes: 512,
            });
        expect(first.status).toBe(201);

        const second = await request(limitedApp)
            .post('/api/v1/documents/upload-intents')
            .set('Authorization', 'Bearer owner-token')
            .send({
                filename: 'handbook.md',
                contentType: 'text/markdown',
                sizeBytes: 512,
            });
        expect(second.status).toBe(429);
        expect(second.headers['retry-after']).toBe('60');
        expect(second.body.error.code).toBe('RATE_LIMITED');
    });

    it('returns a short-lived signed download URL for workspace members', async () => {
        vi.mocked(repo.findDocumentInWorkspace).mockResolvedValue({
            id: DOC_ID,
            workspaceId: WORKSPACE_A,
            originalFilename: 'handbook.md',
            contentType: 'text/markdown',
            sizeBytes: 512,
            storageKey: `workspaces/${WORKSPACE_A}/documents/${DOC_ID}`,
            status: 'ready',
            errorCode: null,
            createdAt: new Date(),
            updatedAt: new Date(),
        });
        vi.mocked(storage.createDocumentSignedDownload).mockResolvedValue({
            url: 'https://example.supabase.co/storage/v1/object/sign/documents/file?token=abc',
            expiresInSeconds: 60,
        });

        const res = await request(app)
            .get(`/api/v1/documents/${DOC_ID}/download`)
            .set('Authorization', 'Bearer member-token');

        expect(res.status).toBe(200);
        expect(res.body).toEqual({
            documentId: DOC_ID,
            filename: 'handbook.md',
            url: 'https://example.supabase.co/storage/v1/object/sign/documents/file?token=abc',
            expiresInSeconds: 60,
        });
    });

    it('returns 404 when requesting download URL for a deleting document', async () => {
        vi.mocked(repo.findDocumentInWorkspace).mockResolvedValue({
            id: DOC_ID,
            workspaceId: WORKSPACE_A,
            originalFilename: 'handbook.md',
            contentType: 'text/markdown',
            sizeBytes: 512,
            storageKey: `workspaces/${WORKSPACE_A}/documents/${DOC_ID}`,
            status: 'deleting',
            errorCode: null,
            createdAt: new Date(),
            updatedAt: new Date(),
        });

        const res = await request(app)
            .get(`/api/v1/documents/${DOC_ID}/download`)
            .set('Authorization', 'Bearer member-token');

        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe('DOCUMENT_NOT_FOUND');
    });
});
