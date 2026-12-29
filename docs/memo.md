### 1. What is this project?
A **multi-tenant RAG knowledge base** where teams upload internal PDF and Markdown documents into isolated workspaces and ask questions. It answers **only** from retrieved workspace documents, streams the response, and attaches clickable citations (document name, page/section, excerpt).

### 2. Who is it for?
- **Primary users:** Small teams who need a trustworthy way to search internal policies, handbooks, technical notes, or product docs—and verify every answer back to the source.
- **Engineering purpose:** A portfolio-grade backend demonstrating production patterns beyond a basic "chat with PDF" demo (tenant isolation, async BullMQ ingestion, object storage, hybrid search, retries, security controls, and evaluation).

### 3. What is it not? (v1 Non-goals)
- Not an OCR tool for scanned/image-only PDFs.
- Not a universal connector/crawler (no DOCX, CSV, web crawling, or Google Drive sync).
- Not a document versioning/replacement system.
- Not fine-grained per-folder permissions (access is strictly at the workspace level: `owner` and `member`).
- Not an autonomous agent that takes external actions.

### 4. What does "done" look like?
- **Tenant isolation:** No user can ever list, retrieve, or query documents/chunks outside their workspace.
- **Async ingestion:** Valid PDF/Markdown uploads (up to 50 active docs per workspace) reach `ready` in the background without blocking HTTP requests.
- **Grounded, cited answers:** Every answer includes at least one clickable citation from retrieved evidence.
- **Honest refusals:** Questions without enough retrieved evidence are explicitly refused (`INSUFFICIENT_EVIDENCE`) instead of hallucinating.
- **Measurable quality & live demo:** A TypeScript golden-dataset evaluation suite catches retrieval regressions, and a live demo is deployed with documented API/worker scaling.

### 5. What's the smallest version that proves it?
One isolated workspace where an **owner** uploads a single Markdown or PDF document (via signed URL → async worker → `ready`), and a **member** asks two questions:
1. One **answerable** question → streams an accurate answer with a clickable citation.
2. One **unanswerable** question → explicitly refuses with `INSUFFICIENT_EVIDENCE` (and a second workspace cannot see the document).
