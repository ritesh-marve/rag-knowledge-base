# Technical Requirements Document — RAG Knowledge Base

## Required services and libraries

- Node.js 22 LTS and TypeScript with `strict` enabled.
- HTTP API with Fastify or Express; choose one before scaffolding and use Zod at all trust boundaries.
- Neon PostgreSQL, Drizzle ORM/Kit migrations, and pgvector.
- Upstash Redis with BullMQ for ingestion/deletion jobs and Redis-based rate limits.
- Cloudflare R2 using an S3-compatible client and presigned uploads.
- Clerk for authentication and organization membership.
- OpenAI SDK behind `AiProvider`, `EmbeddingProvider`, and `AnswerProvider` interfaces.
- Pino/Pino HTTP for structured logs and request correlation.
- Vitest for unit/integration tests and a TypeScript (`tsx`) evaluation runner.
- Docker, Docker Compose, GitHub Actions, and a cloud deployment.

## Operational requirements

- Validate configuration at startup. Required secrets include database URL, Redis URL, R2 credentials, Clerk keys, OpenAI key, and public base URLs.
- Use database migrations only; never change production schema manually.
- Log JSON in production. Include request/job IDs, workspace ID only when safe, document/job IDs, latency, and error stacks. Never log file content, auth tokens, or full prompts by default.
- Health endpoints distinguish process liveness from dependency readiness.
- HTTP requests must time out and external calls must have bounded retry policies.
- Background jobs use a deterministic job ID or an idempotency key, retry with exponential backoff, and surface terminal failures.
- The API must return stable, documented error codes.

## Quality requirements

- Type checking, linting, unit tests, route tests, and build run on every pull request/push.
- Integration tests run against disposable PostgreSQL and Redis services in CI before calling real providers.
- Provider calls are mocked in ordinary tests; real-provider evaluations are an explicit, budgeted command and are not required on every push.
- Docker builds are multi-stage and run as a non-root user.

## Deployment requirements

- Deploy a live API/dashboard demonstration using managed Neon, Upstash, and R2.
- Document two modes: free-demo co-located worker mode and production mode with independent API and worker services.
- Store all secrets in platform configuration, not Git or `.env` files.
- Use a release migration step before application instances receive traffic.

