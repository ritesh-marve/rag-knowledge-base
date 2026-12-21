import { randomUUID } from 'node:crypto';
import { AppError } from '../../shared/error.js';
import {
    countActiveDocuments,
    findDocumentInWorkspace,
    findSafeDocumentInWorkspace,
    insertDocument,
    listWorkspaceDocuments,
    markDocumentDeleting,
} from './document.repository.js';
import {
    createDocumentSignedDownload,
    createDocumentSignedUpload,
} from '../../storage/storage.service.js';
import { documentDeletionQueue } from '../../queue/documentDeletion.queue.js';

const MAX_DOCUMENT_SIZE_BYTES = 5 * 1024 * 1024;
const MAX_ACTIVE_DOCUMENTS = 50;

const SUPPORTED_CONTENT_TYPES = new Set([
    'application/pdf',
    'text/markdown',
    'text/plain',
]);

export interface CreateUploadIntentInput {
    workspaceId: string;
    filename: string;
    contentType: string;
    sizeBytes: number;
}

export async function createUploadIntent(
    input: CreateUploadIntentInput,
) {
    if (
        input.sizeBytes <= 0 ||
        input.sizeBytes > MAX_DOCUMENT_SIZE_BYTES
    ) {
        throw new AppError(
            400,
            'VALIDATION_ERROR',
            'Document size must be between 1 byte and 5 MB',
        );
    }

    if (!SUPPORTED_CONTENT_TYPES.has(input.contentType)) {
        throw new AppError(
            400,
            'VALIDATION_ERROR',
            'Only PDF and Markdown documents are supported',
        );
    }

    const activeDocumentCount = await countActiveDocuments(
        input.workspaceId,
    );

    if (activeDocumentCount >= MAX_ACTIVE_DOCUMENTS) {
        throw new AppError(
            409,
            'DOCUMENT_LIMIT_REACHED',
            'A workspace can have at most 50 active documents',
        );
    }

    const storageKey = `workspaces/${input.workspaceId}/documents/${randomUUID()}`;

    const upload = await createDocumentSignedUpload(storageKey);

    const document = await insertDocument({
        workspaceId: input.workspaceId,
        filename: input.filename,
        contentType: input.contentType,
        sizeBytes: input.sizeBytes,
        storageKey,
    });

    return { document, upload };
}



export async function listDocuments(workspaceId: string) {
    return listWorkspaceDocuments(workspaceId);
}

export async function getDocument(documentId: string, workspaceId: string) {
    const document = await findSafeDocumentInWorkspace(documentId, workspaceId);

    if (!document) {
        throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found');
    }

    return document;
}

export async function getDocumentDownloadUrl(
    documentId: string,
    workspaceId: string,
) {
    const document = await findDocumentInWorkspace(documentId, workspaceId);

    if (!document || document.status === 'deleting') {
        throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found');
    }

    if (document.status === 'pending_upload') {
        throw new AppError(
            409,
            'UPLOAD_NOT_CONFIRMED',
            'Document upload has not been confirmed yet',
        );
    }

    const download = await createDocumentSignedDownload(
        document.storageKey,
        document.originalFilename,
    );

    return {
        documentId: document.id,
        filename: document.originalFilename,
        ...download,
    };
}

async function enqueueDocumentDeletion(
    documentId: string,
    workspaceId: string,
): Promise<void> {
    await documentDeletionQueue.add(
        'delete-document',
        { documentId, workspaceId },
        { jobId: `delete-${documentId}` },
    );
}

export async function deleteDocument(documentId: string, workspaceId: string) {
    const deleted = await markDocumentDeleting(documentId, workspaceId);
    if (deleted) {
        await enqueueDocumentDeletion(deleted.id, workspaceId);
        return deleted;
    }

    const existing = await findDocumentInWorkspace(documentId, workspaceId);
    if (!existing) {
        throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document not found');
    }

    if (existing.status === 'deleting') {
        await enqueueDocumentDeletion(existing.id, workspaceId);
    }

    return {
        id: existing.id,
        status: existing.status,
    };
}