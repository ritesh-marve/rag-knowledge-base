import { createClient } from '@supabase/supabase-js';
import type {
    ApiErrorEnvelope,
    ChatMessage,
    Citation,
    DocumentRecord,
    SignedUpload,
} from './types';

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? '';
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL ?? '';
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY ?? '';

export class ApiClientError extends Error {
    constructor(
        public readonly status: number,
        public readonly code: string,
        message: string,
    ) {
        super(message);
    }
}

async function apiFetch<T>(
    path: string,
    token: string,
    init: RequestInit = {},
): Promise<T> {
    const res = await fetch(`${API_BASE}${path}`, {
        ...init,
        headers: {
            Authorization: `Bearer ${token}`,
            ...(init.body ? { 'Content-Type': 'application/json' } : {}),
            ...(init.headers ?? {}),
        },
    });

    if (!res.ok) {
        const body = (await res.json().catch(() => null)) as ApiErrorEnvelope | null;
        throw new ApiClientError(
            res.status,
            body?.error?.code ?? 'REQUEST_FAILED',
            body?.error?.message ?? `Request failed (${res.status})`,
        );
    }

    return (await res.json()) as T;
}

export async function listDocuments(token: string): Promise<DocumentRecord[]> {
    const data = await apiFetch<{ documents: DocumentRecord[] }>(
        '/api/v1/documents',
        token,
    );
    return data.documents;
}

export async function createUploadIntent(
    token: string,
    input: { filename: string; contentType: string; sizeBytes: number },
): Promise<{ documentId: string; status: string; upload: SignedUpload }> {
    return apiFetch('/api/v1/documents/upload-intents', token, {
        method: 'POST',
        body: JSON.stringify(input),
    });
}

export async function uploadFileToSupabase(
    upload: SignedUpload,
    file: File,
    contentType: string,
): Promise<void> {
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
        throw new Error(
            'VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY must be configured in web/.env',
        );
    }

    const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: { persistSession: false, autoRefreshToken: false },
    });

    const { error } = await client.storage
        .from(upload.bucket)
        .uploadToSignedUrl(upload.path, upload.token, file, {
            contentType,
        });

    if (error) {
        throw new Error(`Storage upload failed: ${error.message}`);
    }
}

export async function completeDocumentUpload(
    token: string,
    documentId: string,
): Promise<{ documentId: string; status: string }> {
    return apiFetch(`/api/v1/documents/${documentId}/complete`, token, {
        method: 'POST',
    });
}

export async function deleteDocument(
    token: string,
    documentId: string,
): Promise<{ documentId: string; status: string }> {
    return apiFetch(`/api/v1/documents/${documentId}`, token, {
        method: 'DELETE',
    });
}

export async function getDocumentDownloadUrl(
    token: string,
    documentId: string,
): Promise<{ documentId: string; filename: string; url: string; expiresInSeconds: number }> {
    return apiFetch(`/api/v1/documents/${documentId}/download`, token);
}

export async function createConversation(
    token: string,
    title?: string,
): Promise<{ conversationId: string; title: string | null }> {
    return apiFetch('/api/v1/conversations', token, {
        method: 'POST',
        body: JSON.stringify(title ? { title } : {}),
    });
}

export async function listConversationMessages(
    token: string,
    conversationId: string,
): Promise<ChatMessage[]> {
    const data = await apiFetch<{ messages: ChatMessage[] }>(
        `/api/v1/conversations/${conversationId}/messages`,
        token,
    );
    return data.messages;
}

export interface StreamAnswerCallbacks {
    onDelta: (text: string) => void;
    onCitation: (citation: Citation) => void;
    onCompleted: (payload: { messageId: string; latencyMs: number }) => void;
    onRefused: (payload: { code: string; message: string }) => void;
    onError: (message: string) => void;
}

export async function streamConversationAnswer(
    token: string,
    conversationId: string,
    question: string,
    callbacks: StreamAnswerCallbacks,
    signal?: AbortSignal,
): Promise<void> {
    const res = await fetch(
        `${API_BASE}/api/v1/conversations/${conversationId}/answers`,
        {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
                Accept: 'text/event-stream',
            },
            body: JSON.stringify({ question }),
            signal,
        },
    );

    if (!res.ok) {
        const body = (await res.json().catch(() => null)) as ApiErrorEnvelope | null;
        throw new ApiClientError(
            res.status,
            body?.error?.code ?? 'REQUEST_FAILED',
            body?.error?.message ?? `Answer request failed (${res.status})`,
        );
    }

    if (!res.body) {
        throw new Error('No response stream received from server');
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
        const { done, value } = await reader.read();
        if (done) {
            break;
        }

        buffer += decoder.decode(value, { stream: true });
        const blocks = buffer.split('\n\n');
        buffer = blocks.pop() ?? '';

        for (const block of blocks) {
            const lines = block.split('\n');
            let eventType = 'message';
            const dataLines: string[] = [];

            for (const line of lines) {
                if (line.startsWith('event:')) {
                    eventType = line.slice('event:'.length).trim();
                } else if (line.startsWith('data:')) {
                    dataLines.push(line.slice('data:'.length).trim());
                }
            }

            if (dataLines.length === 0) {
                continue;
            }

            const payload = JSON.parse(dataLines.join('\n')) as Record<string, unknown>;

            switch (eventType) {
                case 'answer.delta':
                    callbacks.onDelta(String(payload.text ?? ''));
                    break;
                case 'citation':
                    callbacks.onCitation(payload as unknown as Citation);
                    break;
                case 'answer.completed':
                    callbacks.onCompleted({
                        messageId: String(payload.messageId ?? ''),
                        latencyMs: Number(payload.latencyMs ?? 0),
                    });
                    break;
                case 'answer.refused':
                    callbacks.onRefused({
                        code: String(payload.code ?? 'INSUFFICIENT_EVIDENCE'),
                        message: String(
                            payload.message ??
                                'I could not find enough evidence in this workspace.',
                        ),
                    });
                    break;
                case 'error':
                    callbacks.onError(String(payload.message ?? 'Streaming error'));
                    break;
            }
        }
    }
}
