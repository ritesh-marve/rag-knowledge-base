import { useCallback, useEffect, useState, type ChangeEvent } from 'react';
import {
    completeDocumentUpload,
    createUploadIntent,
    deleteDocument,
    getDocumentDownloadUrl,
    listDocuments,
    uploadFileToSupabase,
} from '../api';
import type { DocumentRecord } from '../types';

const MAX_SIZE_BYTES = 5 * 1024 * 1024;

function resolveContentType(file: File): 'application/pdf' | 'text/markdown' | 'text/plain' | null {
    const lower = file.name.toLowerCase();
    if (file.type === 'application/pdf' || lower.endsWith('.pdf')) {
        return 'application/pdf';
    }
    if (file.type === 'text/markdown' || lower.endsWith('.md') || lower.endsWith('.markdown')) {
        return 'text/markdown';
    }
    if (file.type === 'text/plain' || lower.endsWith('.txt')) {
        return 'text/plain';
    }
    return null;
}

function formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function fileExtBadge(filename: string): string {
    const ext = filename.split('.').pop()?.toUpperCase();
    if (ext && ext.length <= 4) return ext;
    return 'DOC';
}

export interface DocumentsPanelProps {
    orgId: string;
    isOwner: boolean;
    getAuthToken: () => Promise<string>;
    onDocumentsChange?: (docs: DocumentRecord[]) => void;
}

export function DocumentsPanel({
    orgId,
    isOwner,
    getAuthToken,
    onDocumentsChange,
}: DocumentsPanelProps) {
    const [documents, setDocuments] = useState<DocumentRecord[]>([]);
    const [loading, setLoading] = useState(true);
    const [uploading, setUploading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const refresh = useCallback(async () => {
        try {
            const token = await getAuthToken();
            const docs = await listDocuments(token);
            setDocuments(docs);
            onDocumentsChange?.(docs);
            setError(null);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Failed to load documents');
        } finally {
            setLoading(false);
        }
    }, [getAuthToken, onDocumentsChange]);

    useEffect(() => {
        setLoading(true);
        void refresh();
    }, [orgId, refresh]);

    useEffect(() => {
        const hasInFlight = documents.some(
            (doc) =>
                doc.status === 'queued' ||
                doc.status === 'processing' ||
                doc.status === 'deleting',
        );
        if (!hasInFlight) return;

        const timer = window.setInterval(() => {
            void refresh();
        }, 2500);

        return () => window.clearInterval(timer);
    }, [documents, refresh]);

    async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file) return;

        const contentType = resolveContentType(file);
        if (!contentType) {
            setError('Only PDF (.pdf), Markdown (.md), and text (.txt) files are supported.');
            return;
        }
        if (file.size <= 0 || file.size > MAX_SIZE_BYTES) {
            setError('File size must be between 1 byte and 5 MB.');
            return;
        }

        setUploading(true);
        setError(null);

        try {
            const token = await getAuthToken();
            const intent = await createUploadIntent(token, {
                filename: file.name,
                contentType,
                sizeBytes: file.size,
            });
            await uploadFileToSupabase(intent.upload, file, contentType);
            await completeDocumentUpload(token, intent.documentId);
            await refresh();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Upload failed');
        } finally {
            setUploading(false);
        }
    }

    async function handleDelete(documentId: string) {
        setError(null);
        try {
            const token = await getAuthToken();
            await deleteDocument(token, documentId);
            await refresh();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Delete failed');
        }
    }

    async function handleDownload(documentId: string) {
        setError(null);
        try {
            const token = await getAuthToken();
            const { url } = await getDocumentDownloadUrl(token, documentId);
            window.open(url, '_blank', 'noopener,noreferrer');
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Download failed');
        }
    }

    return (
        <section className="panel">
            <div className="panel-header">
                <div className="panel-title-group">
                    <h2>Workspace documents</h2>
                    <p className="muted small">
                        {documents.length} / 50 active · direct-to-storage uploads
                    </p>
                </div>
                <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => void refresh()}
                    disabled={loading}
                >
                    Refresh
                </button>
            </div>

            <div className="panel-body">
                {isOwner ? (
                    <label className={`upload-dropzone ${uploading ? 'is-disabled' : ''}`}>
                        <input
                            type="file"
                            accept=".pdf,.md,.markdown,.txt,application/pdf,text/markdown,text/plain"
                            onChange={handleFileChange}
                            disabled={uploading}
                        />
                        <span>
                            {uploading
                                ? 'Uploading directly to Supabase Storage...'
                                : '+ Upload PDF, Markdown, or TXT (max 5 MB)'}
                        </span>
                    </label>
                ) : (
                    <p className="role-note">
                        Member role: you can query ready documents. Only workspace owners can upload or delete.
                    </p>
                )}

                {error && <div className="alert-error">{error}</div>}

                {loading ? (
                    <p className="muted small">Loading workspace documents...</p>
                ) : documents.length === 0 ? (
                    <p className="muted small">No documents uploaded in this workspace yet.</p>
                ) : (
                    <>
                        <div className="doc-table-head">
                            <span>Document</span>
                            <span>Status</span>
                            <span>Action</span>
                        </div>
                        <ul className="doc-list">
                            {documents.map((doc) => (
                                <li key={doc.id} className="doc-item">
                                    <div className="doc-left">
                                        <span className="doc-icon">
                                            {fileExtBadge(doc.originalFilename)}
                                        </span>
                                        <div className="doc-meta">
                                            <span className="doc-name" title={doc.originalFilename}>
                                                {doc.originalFilename}
                                            </span>
                                            <span className="doc-sub">
                                                {formatBytes(doc.sizeBytes)}
                                            </span>
                                        </div>
                                    </div>
                                    <div className="doc-actions">
                                        <span className={`badge badge-${doc.status}`}>
                                            {doc.status.replace('_', ' ')}
                                        </span>
                                        {doc.status !== 'pending_upload' && doc.status !== 'deleting' && (
                                            <button
                                                type="button"
                                                className="btn-secondary"
                                                style={{
                                                    padding: '6px',
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'center',
                                                }}
                                                title={`Download ${doc.originalFilename}`}
                                                aria-label={`Download ${doc.originalFilename}`}
                                                onClick={() => void handleDownload(doc.id)}
                                            >
                                                <svg
                                                    width="14"
                                                    height="14"
                                                    viewBox="0 0 24 24"
                                                    fill="none"
                                                    stroke="currentColor"
                                                    strokeWidth="2"
                                                    strokeLinecap="round"
                                                    strokeLinejoin="round"
                                                    aria-hidden="true"
                                                >
                                                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                                                    <polyline points="7 10 12 15 17 10" />
                                                    <line x1="12" y1="15" x2="12" y2="3" />
                                                </svg>
                                            </button>
                                        )}
                                        {isOwner && doc.status !== 'deleting' && (
                                            <button
                                                type="button"
                                                className="btn-danger"
                                                style={{
                                                    padding: '6px',
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'center',
                                                }}
                                                title={`Delete ${doc.originalFilename}`}
                                                aria-label={`Delete ${doc.originalFilename}`}
                                                onClick={() => void handleDelete(doc.id)}
                                            >
                                                <svg
                                                    width="14"
                                                    height="14"
                                                    viewBox="0 0 24 24"
                                                    fill="none"
                                                    stroke="currentColor"
                                                    strokeWidth="2"
                                                    strokeLinecap="round"
                                                    strokeLinejoin="round"
                                                    aria-hidden="true"
                                                >
                                                    <polyline points="3 6 5 6 21 6" />
                                                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                                                    <line x1="10" y1="11" x2="10" y2="17" />
                                                    <line x1="14" y1="11" x2="14" y2="17" />
                                                </svg>
                                            </button>
                                        )}
                                    </div>
                                </li>
                            ))}
                        </ul>
                    </>
                )}
            </div>
        </section>
    );
}
