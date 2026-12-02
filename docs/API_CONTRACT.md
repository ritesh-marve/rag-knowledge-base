# API Contract — v1

All non-health routes require a valid Clerk session. The API derives workspace identity from the authenticated organization context rather than accepting it as a trusted arbitrary path parameter.

## Documents

| Endpoint | Role | Purpose |
| --- | --- | --- |
| `POST /api/v1/documents/upload-intents` | owner | Validate metadata/quota, create pending document, return presigned R2 upload details |
| `POST /api/v1/documents/:documentId/complete` | owner | Confirm successful R2 upload and enqueue ingestion |
| `GET /api/v1/documents` | member | List documents and ingestion status in current workspace |
| `GET /api/v1/documents/:documentId` | member | Fetch safe document metadata |
| `DELETE /api/v1/documents/:documentId` | owner | Mark document deleting and enqueue cleanup |

`upload-intents` accepts `filename`, `contentType`, and `sizeBytes`. Supported values are `application/pdf`, `text/markdown`, and `text/plain` only if the Markdown decision accepts it. The API rejects files above 20 MB or a workspace with 50 active documents.

## Answers

| Endpoint | Role | Purpose |
| --- | --- | --- |
| `POST /api/v1/conversations` | member | Create or resume a conversation |
| `POST /api/v1/conversations/:conversationId/answers` | member | Submit a question and receive an SSE stream |
| `GET /api/v1/conversations/:conversationId/messages` | member | Read saved question/answer history |

The answer request accepts `{ "question": "..." }`. The stream emits:

```text
event: answer.delta
data: {"text":"..."}

event: citation
data: {"documentId":"...","documentName":"...","pageNumber":3,"sectionTitle":null,"excerpt":"..."}

event: answer.completed
data: {"messageId":"...","latencyMs":1234}
```

When evidence is insufficient, no model-generated answer is streamed:

```text
event: answer.refused
data: {"code":"INSUFFICIENT_EVIDENCE","message":"I could not find enough evidence in this workspace."}
```

## Error envelope

```json
{
  "error": {
    "code": "DOCUMENT_LIMIT_REACHED",
    "message": "A workspace can have at most 50 active documents.",
    "requestId": "optional-correlation-id"
  }
}
```

Initial stable codes: `UNAUTHENTICATED`, `FORBIDDEN`, `VALIDATION_ERROR`, `DOCUMENT_LIMIT_REACHED`, `DOCUMENT_NOT_FOUND`, `UPLOAD_NOT_CONFIRMED`, `RATE_LIMITED`, `INSUFFICIENT_EVIDENCE`, and `INTERNAL_ERROR`.

