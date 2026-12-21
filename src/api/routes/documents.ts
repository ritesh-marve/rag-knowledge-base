import { Router } from 'express';
import { z } from 'zod';
import { getAuthContext, requireRole } from '../middleware/auth.js';
import {
    createUploadRateLimiter,
    type RateLimitOptions,
} from '../middleware/rate-limit.js';
import {
    createUploadIntent,
    deleteDocument,
    getDocument,
    getDocumentDownloadUrl,
    listDocuments,
} from '../../module/documents/document.service.js';
import { AppError } from '../../shared/error.js';
import { completeDocumentUpload } from '../../module/documents/document-completion.service.js';

const createUploadIntentSchema = z.object({
    filename: z.string().trim().min(1).max(255),
    contentType: z.enum([
        'application/pdf',
        'text/markdown',
        'text/plain',
    ]),
    sizeBytes: z.number().int().positive(),
});

function parseDocumentId(rawId: unknown): string {
    const result = z.string().uuid().safeParse(rawId);
    if (!result.success) {
        throw new AppError(400, 'VALIDATION_ERROR', 'A valid document ID is required');
    }
    return result.data;
}


export interface DocumentsRouterDeps {
    rateLimit?: RateLimitOptions;
}

export function createDocumentsRouter(
    deps: DocumentsRouterDeps = {},
): Router {
    const router = Router();
    const uploadRateLimiter = createUploadRateLimiter(deps.rateLimit);

    router.post(
        '/api/v1/documents/upload-intents',
        requireRole('owner'),
        uploadRateLimiter,
        async (req, res, next) => {
            try {
                const validation = createUploadIntentSchema.safeParse(req.body);

                if (!validation.success) {
                    return res.status(400).json({
                        error: {
                            code: 'VALIDATION_ERROR',
                            message: validation.error.issues[0]?.message ?? 'Invalid request body',
                            requestId: req.id,
                        },
                    });
                }

                const { workspaceId } = getAuthContext(req);

                const uploadIntent = await createUploadIntent({
                    workspaceId,
                    ...validation.data,
                });

                req.log.info(
                    { documentId: uploadIntent.document.id, status: uploadIntent.document.status },
                    'Upload intent created',
                );

                return res.status(201).json({
                    documentId: uploadIntent.document.id,
                    status: uploadIntent.document.status,
                    upload: uploadIntent.upload,
                });


            } catch (error) {
                next(error);
            }
        },
    );

    router.post(
        '/api/v1/documents/:documentId/complete',
        requireRole('owner'),
        uploadRateLimiter,
        async (req, res, next) => {
            try {
                const idValidation = z.string().uuid().safeParse(req.params.documentId);

                if (!idValidation.success) {
                    return res.status(400).json({
                        error: {
                            code: 'VALIDATION_ERROR',
                            message: 'A valid document ID is required',
                            requestId: req.id,
                        },
                    });
                }

                const documentId = idValidation.data;

                const { workspaceId } = getAuthContext(req);

                const document = await completeDocumentUpload(
                    documentId,
                    workspaceId,
                );

                req.log.info(
                    { documentId: document.id, status: document.status },
                    'Document upload confirmed',
                );

                return res.status(202).json({
                    documentId: document.id,
                    status: document.status,
                });
            } catch (error) {
                next(error);
            }
        },
    );

    router.get('/api/v1/documents', async (req, res, next) => {
        try {
            const { workspaceId } = getAuthContext(req);
            const documents = await listDocuments(workspaceId);
            return res.status(200).json({ documents });
        } catch (error) {
            next(error);
        }
    });

    router.get('/api/v1/documents/:documentId', async (req, res, next) => {
        try {
            const documentId = parseDocumentId(req.params.documentId);
            const { workspaceId } = getAuthContext(req);
            const document = await getDocument(documentId, workspaceId);
            return res.status(200).json({ document });
        } catch (error) {
            next(error);
        }
    });

    router.get('/api/v1/documents/:documentId/download', async (req, res, next) => {
        try {
            const documentId = parseDocumentId(req.params.documentId);
            const { workspaceId } = getAuthContext(req);
            const download = await getDocumentDownloadUrl(documentId, workspaceId);
            return res.status(200).json(download);
        } catch (error) {
            next(error);
        }
    });

    router.delete(
        '/api/v1/documents/:documentId',
        requireRole('owner'),
        async (req, res, next) => {
            try {
                const documentId = parseDocumentId(req.params.documentId);
                const { workspaceId } = getAuthContext(req);
                const document = await deleteDocument(documentId, workspaceId);

                req.log.info(
                    { documentId: document.id, status: document.status },
                    'Document marked for deletion',
                );

                return res.status(202).json({
                    documentId: document.id,
                    status: document.status,
                });
            } catch (error) {
                next(error);
            }
        },
    );




    return router;
}

