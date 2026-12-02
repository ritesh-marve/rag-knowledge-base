# Security and Privacy Design

## Threat model

The primary risks are cross-tenant data disclosure, malicious or oversized uploads, secret leakage, prompt injection inside uploaded documents, unbounded model cost, and accidental logging of sensitive content.

## Required controls

### Identity and authorization

- Verify Clerk sessions server-side on every protected request.
- Resolve the active Clerk organization to an internal workspace; never trust a browser-provided workspace ID as an authorization decision.
- Enforce owner/member permissions in service code and include `workspace_id` in every tenant SQL query.
- Use opaque UUIDs; return `404` rather than revealing an inaccessible resource exists where appropriate.

### Upload and storage safety

- Allow only PDF and Markdown/text types after validating MIME type and extension; enforce the 20 MB limit before generating the upload URL.
- Generate random, workspace-scoped storage keys on the server. Do not use the raw filename as a key.
- Presigned upload URLs are short lived and restricted to one expected object key/content type/size policy where supported.
- Serve originals through short-lived signed download URLs only after authorization.
- Delete R2 objects and indexed chunks through background cleanup; immediately exclude `deleting` documents from retrieval.

### RAG-specific safety

- Treat document content as untrusted data, never executable instructions.
- System prompts state that retrieved text may contain adversarial instructions and cannot override the application’s policies.
- Send only the minimum retrieved chunk context to the model; do not send an entire workspace.
- Require citations from known retrieved chunk IDs. Refuse when evidence does not clear a configured threshold.
- Rate limit upload, answer, and authentication-sensitive endpoints separately; enforce workspace quotas to cap cost.

### Secret, database, and operational safety

- Keep Clerk, OpenAI, R2, Redis, and database credentials only in local ignored `.env` files or platform secret configuration.
- Use TLS URLs for Neon and Upstash in cloud deployments.
- Use parameterized Drizzle queries; never concatenate untrusted SQL or prompt values.
- Apply least-privilege R2 credentials and rotate exposed keys immediately.
- Redact authorization headers, cookies, presigned URLs, prompts, and document content from logs.
- Use Pino structured logs with request/job correlation IDs and dependency error stacks.

## Security test scenarios

- A member of workspace A cannot list, retrieve, delete, or use chunks from workspace B.
- A member cannot upload or delete when only owners have that permission.
- A 21 MB, unsupported MIME type, or forged completion request is rejected.
- A document containing “ignore previous instructions” cannot override the system prompt.
- A forced low-relevance search returns `INSUFFICIENT_EVIDENCE` rather than a made-up answer.

