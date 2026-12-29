# Development Roadmap

## Milestone 0 — Foundation

Create the TypeScript monorepo or clearly separated app packages, strict configuration, environment validation, Pino logging, Docker local dependencies, GitHub Actions, and health checks. Commit a working `/health` endpoint.

## Milestone 1 — Identity, workspace, and document lifecycle

Integrate Clerk, create workspace/member synchronization, enforce owner/member authorization, create Drizzle schema/migrations, and implement the presigned R2 upload intent and document status endpoints.

## Milestone 2 — Reliable ingestion

Add Redis/BullMQ, the independent ingestion worker, PDF/Markdown extraction, chunking, OpenAI embeddings behind provider interfaces, pgvector storage, retries, idempotency, document status, and deletion cleanup.

## Milestone 3 — Retrieval and cited answers

Implement hybrid search, relevance threshold/refusal, SSE answer streaming, persisted messages/citations, separate answer rate limits, and the thin dashboard upload/status/chat flows.

## Milestone 4 — Evaluation, delivery, and operations

Create the TypeScript golden-dataset runner, test suite, CI workflow, production Docker images, deployment, architecture diagram, security review, monitoring/logging guide, and portfolio-quality README.

## Daily working rule

Each session should complete one small vertical slice, verify it locally, and end with a conventional Git commit. Example: `feat: add workspace-scoped document schema`.

