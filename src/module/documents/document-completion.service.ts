import { AppError } from '../../shared/error.js';
import { documentObjectExists } from '../../storage/storage.service.js';
import { documentIngestionQueue } from '../../queue/documentIngestion.queue.js';
import {
    findDocumentInWorkspace,
    markDocumentQueued,
} from './document.repository.js';




export async function completeDocumentUpload(
    documentId: string,
    workspaceId: string,
) {
    const document = await findDocumentInWorkspace(
        documentId,
        workspaceId,
    );

    if (!document) {
        throw new AppError(
            404,
            'DOCUMENT_NOT_FOUND',
            'Document not found',
        );
    }

    if (document.status !== 'pending_upload') {
        return document;
    }

    const fileExists = await documentObjectExists(document.storageKey);

    if (!fileExists) {
        throw new AppError(
            409,
            'UPLOAD_NOT_CONFIRMED',
            'Document file has not been uploaded yet',
        );
    }

    await documentIngestionQueue.add(
        'ingest-document',
        {
            documentId: document.id,
            workspaceId,
        },
        {
            jobId: `ingest-${document.id}`,
        },
    );

    const queuedDocument = await markDocumentQueued(
        document.id,
        workspaceId,
    );

    if (queuedDocument) {
        return queuedDocument;
    }

    const latestDocument = await findDocumentInWorkspace(
        document.id,
        workspaceId,
    );

    if (!latestDocument) {
        throw new AppError(
            500,
            'INTERNAL_ERROR',
            'Document disappeared during upload confirmation',
        );
    }

    return latestDocument;
}