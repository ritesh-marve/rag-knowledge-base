# Product Requirements Document — RAG Knowledge Base

## Product summary

A workspace-based knowledge base where a team uploads internal PDF or Markdown documents and asks questions about them. The system answers only from retrieved workspace documents and includes evidence citations.

## Target user and value

The initial user is a small team that needs a trustworthy way to query policies, handbooks, technical notes, or product documentation. The product reduces time spent manually locating information while preserving a path for the user to verify every answer.

## Goals

- Support isolated workspaces with **owner** and **member** roles.
- Allow owners to upload PDF and Markdown documents up to 20 MB, with a maximum of 50 active documents per workspace.
- Process documents asynchronously and expose clear ingestion status.
- Answer questions using only authorized, retrieved context; stream the answer and return clickable citations.
- Refuse clearly when evidence is insufficient rather than produce unsupported claims.
- Make retrieval and answer quality measurable through a repeatable evaluation suite.

## Non-goals for v1

- OCR for scanned/image-only PDFs.
- DOCX, CSV, web crawling, or connectors such as Google Drive.
- Document version history or replacement workflows.
- Fine-grained per-folder permissions; access is at workspace level.
- Autonomous agents or action-taking tools.

## Primary user journeys

### Owner uploads a document

1. Owner selects a PDF or Markdown file.
2. API verifies identity, workspace role, size, type, and workspace quota.
3. API returns a short-lived presigned R2 upload URL and creates a `pending_upload` document record.
4. Client uploads directly to R2, then confirms completion.
5. API enqueues an ingestion job and the UI shows `queued` or `processing`.
6. Worker extracts, chunks, embeds, and indexes the document. Status becomes `ready` or `failed` with a safe error message.

### Member asks a question

1. Member opens a workspace and submits a question.
2. API authorizes membership, rate limits the request, then runs hybrid retrieval only within that workspace.
3. If evidence is too weak, API streams a refusal explaining that the knowledge base has insufficient evidence.
4. Otherwise, OpenAI produces a streamed answer from the retrieved passages.
5. Client renders the answer and clickable citations with document name, page/section, and excerpt.

### Owner deletes a document

1. API immediately changes status to `deleting`, making the document unavailable to retrieval.
2. A deletion job removes chunks, vectors, and the R2 object.
3. The database document record is deleted or retained as a minimal audit record according to the final retention policy.

## Success criteria

- No user can retrieve a document or chunk outside their workspace.
- A valid supported upload reaches `ready` without blocking the HTTP request.
- Answers include at least one citation when an answer is given.
- The app explicitly refuses questions with insufficient retrieved evidence.
- The golden evaluation suite detects a deliberately introduced retrieval regression.
- A live demo is deployed, and the architecture document explains how API and worker independently scale in production.

