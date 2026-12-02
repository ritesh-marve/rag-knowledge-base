# System Design — RAG Knowledge Base

## Architecture

```text
Browser dashboard
  │ Clerk session / organization identity
  ▼
TypeScript API ─────────────► Neon PostgreSQL + pgvector
  │  authorization, metadata     workspaces, documents, chunks, chats
  │  presigned uploads, SSE
  ├──────────────► Cloudflare R2
  │                 original PDF/Markdown files
  │
  └──────────────► Upstash Redis + BullMQ
                         │
                         ▼
                    Ingestion worker
                    extract → chunk → embed → index
                         │
                         ▼
                    OpenAI provider adapter
```

## Core boundaries

| Component | Responsibility | Must not do |
| --- | --- | --- |
| API | Authentication, authorization, HTTP validation, metadata, retrieval orchestration, answer streaming | Parse large files or execute ingestion inline |
| Worker | Download, extract, chunk, embed, index, cleanup | Trust a job without re-checking document state |
| PostgreSQL | Source of truth for tenancy, document state, chunks, and chat metadata | Store original file blobs |
| R2 | Store original document bytes | Authorize users directly |
| Redis/BullMQ | Queue delivery, retries, rate limits, short-lived cache | Be the system of record |
| Provider adapter | Embeddings and model streaming | Make authorization or database decisions |

## Data flow: ingestion

1. The owner requests an upload and receives a short-lived, single-object presigned URL.
2. The browser uploads directly to R2; the API never buffers PDF bytes.
3. The client confirms upload. The API atomically changes the document state and adds an ingestion job keyed by `documentId`.
4. The worker acquires the job, verifies that the document is still processable, downloads it, and extracts text.
5. The worker creates bounded, overlapping chunks. Each chunk retains page number or Markdown section metadata.
6. The provider adapter embeds chunks in batches. The worker stores chunks and vectors in a transaction, then marks the document `ready`.
7. Jobs retry with exponential backoff. Reprocessing removes or replaces the prior chunk set so retries never duplicate vectors.

## Data flow: question answering

1. Clerk identity maps to an internal workspace and role.
2. The API validates the question, enforces rate limits, and creates a query embedding.
3. Hybrid retrieval filters by `workspace_id` *before* ranking: PostgreSQL full-text search handles exact terms and pgvector handles semantic meaning.
4. A weighted rank produces a small context set. A minimum evidence threshold guards against irrelevant matches.
5. The provider is instructed to answer only from the supplied passages and attach source identifiers.
6. The API streams server-sent events (SSE) to the client: `answer.delta`, `citation`, `answer.completed`, or `answer.refused`.
7. The final answer, selected citations, latency, model, and token/cost metrics are persisted without storing unnecessary document text in logs.

## Multi-tenancy and authorization

`workspace_id` exists on every tenant-owned entity. The authenticated workspace is determined server-side; clients must never choose arbitrary workspace IDs for access control. Every repository method that reads or writes documents, chunks, chats, or messages receives a trusted `workspaceId` and includes it in its SQL condition.

Roles:

- **Owner:** uploads and deletes documents; manages the workspace.
- **Member:** views ready documents and asks questions.

## Reliability decisions and trade-offs

- **BullMQ instead of synchronous ingestion:** fast upload response and isolated retries; introduces eventual consistency and a second process.
- **PostgreSQL + pgvector instead of a dedicated vector database:** one transactional source of truth and less infrastructure; sufficient for the initial size, but a specialist vector store may later be required at much larger scale.
- **Hybrid search instead of vector-only:** better for exact policy names, acronyms, and identifiers; ranking is more complex and must be evaluated.
- **R2 instead of local disk:** files survive restarts and instances can scale horizontally; requires presigned upload and lifecycle cleanup.
- **SSE instead of WebSockets:** simple one-way streaming for answer tokens; does not support bidirectional real-time collaboration.
- **Free demonstration deployment plus production-shaped design:** inexpensive live portfolio app; separate API and worker services are documented for real production scaling.

## Scale path

For a portfolio workload, API and worker may share a small deployment only for the demo. Production separates them: API instances scale on request load; workers scale on queue depth; both use managed PostgreSQL, Redis, and R2. Add queue-depth alerts, dead-letter inspection, connection pooling, per-workspace quotas, and a dedicated vector/search service only after measurements justify them.

