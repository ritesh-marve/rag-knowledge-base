import { Router } from 'express';
import { z } from 'zod';
import { getAuthContext, requireRole } from '../middleware/auth.js';
import { createUploadIntent } from '../../module/documents/document.service.js';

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
                const result = createUploadIntentSchema.safeParse(req.body);

                if (!result.success) {
                    return res.status(400).json({
                        error: {
                            code: 'VALIDATION_ERROR',
                            message: result.error.issues[0]?.message ?? 'Invalid request body',
                            requestId: req.id,
                        },
                    });
                }

                const { workspaceId } = getAuthContext(req);

                const document = await createUploadIntent({
                    workspaceId,
                    ...result.data,
                });

                req.log.info(
                    { documentId: document.id, status: document.status },
                    'Upload intent created',
                );

                return res.status(201).json({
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