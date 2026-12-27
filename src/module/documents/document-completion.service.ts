import { AppError } from '../../shared/error.js';
import { documentObjectExists } from '../../storage/storage.service.js';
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

    const queuedDocument = await markDocumentQueued(
        document.id,
        workspaceId,
    );

    if (queuedDocument) {
        return queuedDocument;
    }

    const latest = await findDocumentInWorkspace(document.id, workspaceId);
    if (!latest) {
        throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found');
    }

    return latest;
}
