# RAG Knowledge Base

A production-minded, multi-tenant knowledge base. Teams upload PDF and Markdown documents, then receive streamed, evidence-backed answers with clickable citations.

## Why this project exists

This project demonstrates backend engineering beyond a basic "chat with PDF" demo: tenant isolation, asynchronous ingestion, object storage, hybrid search, retries, observability, evaluation, CI/CD, and explicit security controls.

## Planned stack

- **API and workers:** Node.js, TypeScript, Fastify or Express (choose during implementation)
- **Authentication:** Clerk organizations, mapped to application workspaces
- **Database:** Neon PostgreSQL, Drizzle ORM, pgvector
- **Queue and rate limiting:** Upstash Redis, BullMQ
- **File storage:** Cloudflare R2 via S3-compatible API
- **AI:** OpenAI through an application-owned provider interface
- **Dashboard:** thin React client (tooling intentionally deferred)
- **Evaluation:** TypeScript runner (`npm run eval` / `npm run eval:live`) plus a versioned golden dataset

Read the documents in [`docs`](./docs/) in this order:

1. `PRD.md` — product behaviour and success criteria
2. `DESIGN.md` — architecture, flows, and trade-offs
3. `TRD.md` — implementation requirements and delivery plan
4. `DATA_MODEL.md` and `API_CONTRACT.md` — contracts before coding
5. `SECURITY.md` and `EVALUATION.md` — production-quality safeguards

