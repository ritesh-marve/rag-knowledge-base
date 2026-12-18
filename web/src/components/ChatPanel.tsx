import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
    createConversation,
    streamConversationAnswer,
} from '../api';
import type { ChatMessage, Citation } from '../types';

export interface ChatPanelProps {
    orgId: string;
    getAuthToken: () => Promise<string>;
}

export function ChatPanel({ orgId, getAuthToken }: ChatPanelProps) {
    const [conversationId, setConversationId] = useState<string | null>(null);
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [question, setQuestion] = useState('');
    const [streaming, setStreaming] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [selectedCitation, setSelectedCitation] = useState<Citation | null>(null);
    const abortRef = useRef<AbortController | null>(null);

    useEffect(() => {
        abortRef.current?.abort();
        setConversationId(null);
        setMessages([]);
        setSelectedCitation(null);
        setError(null);
    }, [orgId]);

    function handleNewChat() {
        abortRef.current?.abort();
        setConversationId(null);
        setMessages([]);
        setSelectedCitation(null);
        setError(null);
    }

    async function handleSubmit(event: FormEvent) {
        event.preventDefault();
        const trimmed = question.trim();
        if (!trimmed || streaming) return;

        setQuestion('');
        setError(null);
        setStreaming(true);

        const userMsgId = `user-${Date.now()}`;
        const assistantMsgId = `assistant-${Date.now()}`;

        setMessages((prev) => [
            ...prev,
            { id: userMsgId, role: 'user', content: trimmed },
            { id: assistantMsgId, role: 'assistant', content: '', citations: [] },
        ]);

        const controller = new AbortController();
        abortRef.current = controller;

        try {
            const token = await getAuthToken();
            let activeConversationId = conversationId;
            if (!activeConversationId) {
                const created = await createConversation(token, trimmed.slice(0, 80));
                activeConversationId = created.conversationId;
                setConversationId(activeConversationId);
            }

            await streamConversationAnswer(
                token,
                activeConversationId,
                trimmed,
                {
                    onDelta: (text) => {
                        setMessages((prev) =>
                            prev.map((m) =>
                                m.id === assistantMsgId
                                    ? { ...m, content: m.content + text }
                                    : m,
                            ),
                        );
                    },
                    onCitation: (citation) => {
                        setMessages((prev) =>
                            prev.map((m) =>
                                m.id === assistantMsgId
                                    ? {
                                        ...m,
                                        citations: [...(m.citations ?? []), citation],
                                    }
                                    : m,
                            ),
                        );
                    },
                    onCompleted: ({ latencyMs }) => {
                        setMessages((prev) =>
                            prev.map((m) =>
                                m.id === assistantMsgId ? { ...m, latencyMs } : m,
                            ),
                        );
                    },
                    onRefused: ({ message }) => {
                        setMessages((prev) =>
                            prev.map((m) =>
                                m.id === assistantMsgId
                                    ? { ...m, content: message, refused: true }
                                    : m,
                            ),
                        );
                    },
                    onError: (msg) => {
                        setError(msg);
                    },
                },
                controller.signal,
            );
        } catch (err) {
            if (err instanceof DOMException && err.name === 'AbortError') {
                return;
            }
            const msg = err instanceof Error ? err.message : 'Failed to get answer';
            setError(msg);
            setMessages((prev) => prev.filter((m) => m.id !== assistantMsgId || m.content.length > 0));
        } finally {
            setStreaming(false);
            abortRef.current = null;
        }
    }

    return (
        <section className="panel chat-panel">
            <div className="panel-header">
                <div className="panel-title-group">
                    <h2>Ask Knowledge Base</h2>
                    <p className="muted small">
                        Hybrid pgvector + FTS retrieval with verifiable citations
                    </p>
                </div>
                <button
                    type="button"
                    className="btn-secondary"
                    onClick={handleNewChat}
                    disabled={streaming}
                >
                    New chat
                </button>
            </div>

            {error && (
                <div className="panel-body" style={{ paddingBottom: 0 }}>
                    <div className="alert-error">{error}</div>
                </div>
            )}

            <div className="chat-messages">
                {messages.length === 0 ? (
                    <div className="empty-state">
                        Ask a question about any <strong>ready</strong> document in your workspace.
                    </div>
                ) : (
                    messages.map((msg) => (
                        <article
                            key={msg.id}
                            className={`message message-${msg.role} ${msg.refused ? 'message-refused' : ''}`}
                        >
                            <div className="message-role">
                                {msg.role === 'user' ? 'You' : 'Assistant'}
                                {typeof msg.latencyMs === 'number' && (
                                    <span className="muted small"> · {msg.latencyMs} ms</span>
                                )}
                            </div>
                            <div className="message-body">
                                {msg.content || (streaming ? 'Searching & streaming...' : '')}
                            </div>
                            {msg.citations && msg.citations.length > 0 && (
                                <div className="citations-row">
                                    {msg.citations.map((citation, idx) => (
                                        <button
                                            key={`${msg.id}-cit-${idx}`}
                                            type="button"
                                            className="citation-chip"
                                            onClick={() => setSelectedCitation(citation)}
                                        >
                                            [S{idx + 1}] {citation.documentName}
                                            {citation.pageNumber !== null
                                                ? ` p.${citation.pageNumber}`
                                                : citation.sectionTitle
                                                    ? ` · ${citation.sectionTitle}`
                                                    : ''}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </article>
                    ))
                )}
            </div>

            {selectedCitation && (
                <div className="citation-drawer">
                    <div className="citation-drawer-header">
                        <strong>
                            {selectedCitation.documentName}
                            {selectedCitation.pageNumber !== null
                                ? ` (Page ${selectedCitation.pageNumber})`
                                : selectedCitation.sectionTitle
                                    ? ` (${selectedCitation.sectionTitle})`
                                    : ''}
                        </strong>
                        <button
                            type="button"
                            className="btn-secondary"
                            onClick={() => setSelectedCitation(null)}
                        >
                            Close
                        </button>
                    </div>
                    <p className="citation-excerpt">{selectedCitation.excerpt}</p>
                </div>
            )}

            <form className="chat-form" onSubmit={handleSubmit}>
                <input
                    type="text"
                    placeholder="Ask a question about your workspace documents..."
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    disabled={streaming}
                />
                <button type="submit" className="btn-primary" disabled={streaming || !question.trim()}>
                    {streaming ? 'Streaming...' : 'Ask'}
                </button>
            </form>
        </section>
    );
}
