import { Router } from 'express';
import { z } from 'zod';
import { getAuthContext, requireRole } from '../middleware/auth.js';
import { createUploadIntent } from '../../module/documents/document.service.js';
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

export function createDocumentsRouter(): Router {
    const router = Router();

    router.post(
        '/api/v1/documents/upload-intents',
        requireRole('owner'),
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
        async (req, res, next) => {
            try {
                const { documentId } = req.params;

                if (typeof documentId !== 'string' || documentId.length === 0) {
                    return res.status(400).json({
                        error: {
                            code: 'VALIDATION_ERROR',
                            message: 'A valid document ID is required',
                            requestId: req.id,
                        },
                    });
                }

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



    return router;
}

