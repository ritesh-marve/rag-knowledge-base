import {
    OrganizationSwitcher,
    SignInButton,
    useAuth,
    useOrganization,
    UserButton,
} from '@clerk/react';
import { useCallback, useState } from 'react';
import { ChatPanel } from './components/ChatPanel';
import { DocumentsPanel } from './components/DocumentsPanel';
import type { DocumentRecord } from './types';

type NavTab = 'overview' | 'documents' | 'ask';

function Dashboard() {
    const { getToken, orgId, orgRole } = useAuth();
    const { organization, membership } = useOrganization();
    const [activeTab, setActiveTab] = useState<NavTab>('overview');
    const [docs, setDocs] = useState<DocumentRecord[]>([]);

    const getAuthToken = useCallback(async () => {
        const token = await getToken();
        if (!token) {
            throw new Error('Not authenticated with Clerk');
        }
        return token;
    }, [getToken]);

    const role = membership?.role ?? orgRole;
    const isOwner = role === 'org:admin' || role === 'admin' || role === 'owner';

    if (!orgId || !organization) {
        return (
            <div className="auth-shell">
                <header className="topbar-minimal">
                    <div className="brand-mark">
                        <span className="brand-badge">R</span>
                        <span>RAG Knowledge Base</span>
                    </div>
                    <UserButton />
                </header>
                <main className="empty-org">
                    <div className="empty-card">
                        <h2>Select or create a workspace</h2>
                        <p className="muted small">
                            Documents, embeddings, and conversations are strictly isolated per Clerk Organization.
                        </p>
                        <OrganizationSwitcher hidePersonal />
                    </div>
                </main>
            </div>
        );
    }

    const readyCount = docs.filter((d) => d.status === 'ready').length;
    const inFlightCount = docs.filter(
        (d) =>
            d.status === 'queued' ||
            d.status === 'processing' ||
            d.status === 'pending_upload' ||
            d.status === 'deleting',
    ).length;

    const pageTitle =
        activeTab === 'documents'
            ? 'Documents'
            : activeTab === 'ask'
              ? 'Ask Knowledge Base'
              : 'Knowledge Workspace';

    const pageSubtitle =
        activeTab === 'documents'
            ? 'Upload, track ingestion, and manage workspace files.'
            : activeTab === 'ask'
              ? 'Query ready documents with grounded citations and refusal guardrails.'
              : 'Plan, upload, and query grounded workspace knowledge.';

    return (
        <div className="workspace-shell">
            <aside className="sidebar">
                <div className="sidebar-top">
                    <div className="sidebar-org">
                        <OrganizationSwitcher hidePersonal />
                    </div>

                    <div className="sidebar-section">
                        <div className="sidebar-label">Workspace</div>
                        <button
                            type="button"
                            className={`nav-item ${activeTab === 'overview' ? 'is-active' : ''}`}
                            onClick={() => setActiveTab('overview')}
                        >
                            <span className="nav-dot nav-dot-indigo" />
                            <span>Overview</span>
                        </button>
                        <button
                            type="button"
                            className={`nav-item ${activeTab === 'documents' ? 'is-active' : ''}`}
                            onClick={() => setActiveTab('documents')}
                        >
                            <span className="nav-dot nav-dot-green" />
                            <span>Documents</span>
                        </button>
                        <button
                            type="button"
                            className={`nav-item ${activeTab === 'ask' ? 'is-active' : ''}`}
                            onClick={() => setActiveTab('ask')}
                        >
                            <span className="nav-dot nav-dot-amber" />
                            <span>Ask AI</span>
                        </button>
                    </div>

                    <div className="sidebar-section">
                        <div className="sidebar-label">Retrieval</div>
                        <div className="sidebar-info-row">
                            <span>Search</span>
                            <span className="muted small">Hybrid RRF</span>
                        </div>
                        <div className="sidebar-info-row">
                            <span>Quota</span>
                            <span className="muted small">{docs.length} / 50</span>
                        </div>
                        <div className="sidebar-info-row">
                            <span>Max file</span>
                            <span className="muted small">5 MB</span>
                        </div>
                    </div>
                </div>

                <div className="sidebar-footer">
                    <UserButton />
                    <span className="role-pill">{isOwner ? 'Owner' : 'Member'}</span>
                </div>
            </aside>

            <main className="main-content">
                <header className="page-header">
                    <div>
                        <div className="breadcrumb">
                            {organization.name} / {pageTitle}
                        </div>
                        <h1 className="page-title">{pageTitle}</h1>
                        <p className="page-subtitle">{pageSubtitle}</p>
                    </div>
                    <div className="header-actions">
                        {activeTab !== 'ask' && (
                            <button
                                type="button"
                                className="btn-primary"
                                onClick={() => setActiveTab('ask')}
                            >
                                Ask a question
                            </button>
                        )}
                        {activeTab !== 'documents' && (
                            <button
                                type="button"
                                className="btn-secondary"
                                onClick={() => setActiveTab('documents')}
                            >
                                Manage docs
                            </button>
                        )}
                    </div>
                </header>

                <section className="kpi-grid">
                    <div className="kpi-card">
                        <span className="kpi-label">Active documents</span>
                        <div className="kpi-value-row">
                            <span className="kpi-value">
                                {docs.length}
                                <span className="kpi-unit">/50</span>
                            </span>
                            <span className="kpi-meta kpi-meta-muted">Workspace quota</span>
                        </div>
                    </div>
                    <div className="kpi-card">
                        <span className="kpi-label">Ready to query</span>
                        <div className="kpi-value-row">
                            <span className="kpi-value">{readyCount}</span>
                            <span className="kpi-meta">Indexed in pgvector</span>
                        </div>
                    </div>
                    <div className="kpi-card">
                        <span className="kpi-label">In-flight jobs</span>
                        <div className="kpi-value-row">
                            <span className="kpi-value">{inFlightCount}</span>
                            <span className="kpi-meta kpi-meta-muted">
                                {inFlightCount === 0 ? 'All synced' : 'Processing'}
                            </span>
                        </div>
                    </div>
                </section>

                {activeTab === 'overview' && (
                    <div className="content-grid">
                        <DocumentsPanel
                            orgId={orgId}
                            isOwner={isOwner}
                            getAuthToken={getAuthToken}
                            onDocumentsChange={setDocs}
                        />
                        <ChatPanel orgId={orgId} getAuthToken={getAuthToken} />
                    </div>
                )}

                {activeTab === 'documents' && (
                    <div className="content-single">
                        <DocumentsPanel
                            orgId={orgId}
                            isOwner={isOwner}
                            getAuthToken={getAuthToken}
                            onDocumentsChange={setDocs}
                        />
                    </div>
                )}

                {activeTab === 'ask' && (
                    <div className="content-single">
                        <ChatPanel orgId={orgId} getAuthToken={getAuthToken} />
                    </div>
                )}

                <footer className="integrity-card">
                    <div className="integrity-left">
                        <span className="integrity-label">RAG Guardrails Active</span>
                        <span className="muted small">
                            Tenant-isolated retrieval, untrusted passage delimiters, and evidence-threshold refusal.
                        </span>
                    </div>
                    <div className="integrity-pills">
                        <span className="integrity-pill">Workspace RLS</span>
                        <span className="integrity-pill">Hybrid RRF</span>
                        <span className="integrity-pill">Cited SSE</span>
                    </div>
                </footer>
            </main>
        </div>
    );
}

export function App() {
    const { isLoaded, isSignedIn } = useAuth();

    if (!isLoaded) {
        return (
            <div className="auth-shell">
                <main className="empty-org">
                    <div className="empty-card">
                        <p className="muted small">Loading authentication...</p>
                    </div>
                </main>
            </div>
        );
    }

    if (!isSignedIn) {
        return (
            <div className="auth-shell">
                <header className="topbar-minimal">
                    <div className="brand-mark">
                        <span className="brand-badge">R</span>
                        <span>RAG Knowledge Base</span>
                    </div>
                    <SignInButton mode="modal">
                        <button type="button" className="btn-primary">
                            Sign in
                        </button>
                    </SignInButton>
                </header>
                <main className="empty-org">
                    <div className="empty-card">
                        <h2>Sign in to your workspace</h2>
                        <p className="muted small">
                            Upload PDF, Markdown, or text documents and ask grounded questions with verifiable citations.
                        </p>
                        <SignInButton mode="modal">
                            <button type="button" className="btn-primary">
                                Sign in with Clerk
                            </button>
                        </SignInButton>
                    </div>
                </main>
            </div>
        );
    }

    return <Dashboard />;
}
