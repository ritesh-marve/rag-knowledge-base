export type DocumentStatus =
    | 'pending_upload'
    | 'queued'
    | 'processing'
    | 'ready'
    | 'failed'
    | 'deleting';

export interface DocumentRecord {
    id: string;
    originalFilename: string;
    contentType: string;
    sizeBytes: number;
    status: DocumentStatus;
    errorCode: string | null;
    createdAt: string;
    updatedAt: string;
}

export interface SignedUpload {
    bucket: string;
    path: string;
    token: string;
}

export interface Citation {
    documentId: string;
    documentName: string;
    pageNumber: number | null;
    sectionTitle: string | null;
    excerpt: string;
}

export interface ChatMessage {
    id: string;
    role: 'user' | 'assistant' | 'system';
    content: string;
    citations?: Citation[];
    refused?: boolean;
    latencyMs?: number | null;
    createdAt?: string;
}

export interface ApiErrorEnvelope {
    error?: {
        code?: string;
        message?: string;
        requestId?: string;
    };
}
