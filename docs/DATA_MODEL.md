# Data Model

## Core entities

| Entity | Purpose | Key fields |
| --- | --- | --- |
| `workspaces` | Internal mapping for a Clerk organization | `id`, `clerk_org_id`, `name`, `created_at` |
| `workspace_members` | Application role view for Clerk users | `workspace_id`, `clerk_user_id`, `role` (`owner`, `member`) |
| `documents` | Document lifecycle and R2 location | `id`, `workspace_id`, `original_filename`, `content_type`, `size_bytes`, `storage_key`, `status`, `error_code`, `created_at` |
| `document_chunks` | Searchable passages and citations | `id`, `workspace_id`, `document_id`, `chunk_index`, `content`, `page_number`, `section_title`, `embedding`, `fts_vector` |
| `conversations` | Optional saved question/answer grouping | `id`, `workspace_id`, `created_by`, `title`, `created_at` |
| `messages` | Question/answer audit and usage information | `id`, `workspace_id`, `conversation_id`, `role`, `content`, `model`, `latency_ms`, `input_tokens`, `output_tokens`, `created_at` |
| `message_citations` | Evidence selected for an answer | `message_id`, `chunk_id`, `rank`, `excerpt` |
| `ingestion_runs` | Traceable worker attempts | `id`, `document_id`, `job_id`, `status`, `attempt`, `started_at`, `finished_at`, `failure_reason` |

## Required constraints and indexes

- UUID primary keys; PostgreSQL timestamps stored as `timestamptz`.
- A unique `(workspace_id, storage_key)` constraint prevents object-key collisions.
- A unique `(document_id, chunk_index)` constraint makes chunk writes idempotent.
- Foreign keys preserve document/chunk ownership; chunk deletion follows document deletion.
- Every tenant table indexes `workspace_id`.
- `document_chunks` has a vector index chosen for measured data size and an FTS index for keyword search.
- Document status is one of: `pending_upload`, `queued`, `processing`, `ready`, `failed`, `deleting`.

## Invariants

- A chunk’s `workspace_id` must equal its document’s `workspace_id`.
- Retrieval queries must filter `workspace_id` and document `status = ready`.
- A document marked `deleting` is unavailable immediately, even if R2 cleanup is pending.
- The client never writes status transitions directly; only authorized API/worker flows do.

