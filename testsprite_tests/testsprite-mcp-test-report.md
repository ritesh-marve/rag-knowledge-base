# TestSprite AI Testing Report(MCP)

---

## 1️⃣ Document Metadata
- **Project Name:** rag-knowledge-base
- **Date:** 2026-12-09
- **Prepared by:** TestSprite AI Team

---

## 2️⃣ Requirement Validation Summary

### Requirement: Health Check API
- **Description:** Process liveness (`/health`, `/health/live`) and dependency readiness (`/health/ready`) endpoints.

#### Test TC001 health endpoint process status
- **Test Code:** [TC001_health_endpoint_process_status.py](./TC001_health_endpoint_process_status.py)
- **Test Error:** None
- **Test Visualization and Result:** https://www.testsprite.com/dashboard-v3/o/188b5fc3-4ee2-53fe-96f8-16e4e8539d68/projects/mcp/b07fd136-417b-5cd3-a5fe-bf8e44c2b997/test/6ec05420-5f27-40e4-9a90-3fde7969e60d
- **Status:** ✅ Passed
- **Severity:** LOW
- **Analysis / Findings:** `GET /health` returned `200 OK` with expected process liveness payload and correlation header.
---

#### Test TC002 live endpoint process liveness
- **Test Code:** [TC002_live_endpoint_process_liveness.py](./TC002_live_endpoint_process_liveness.py)
- **Test Error:** None
- **Test Visualization and Result:** https://www.testsprite.com/dashboard-v3/o/188b5fc3-4ee2-53fe-96f8-16e4e8539d68/projects/mcp/b07fd136-417b-5cd3-a5fe-bf8e44c2b997/test/e2dc487b-96c9-4b28-a22d-f508588a96d7
- **Status:** ✅ Passed
- **Severity:** LOW
- **Analysis / Findings:** `GET /health/live` returned `200 OK` confirming API liveness.
---

#### Test TC003 ready endpoint dependency status
- **Test Code:** [TC003_ready_endpoint_dependency_status.py](./TC003_ready_endpoint_dependency_status.py)
- **Test Error:** None
- **Test Visualization and Result:** https://www.testsprite.com/dashboard-v3/o/188b5fc3-4ee2-53fe-96f8-16e4e8539d68/projects/mcp/b07fd136-417b-5cd3-a5fe-bf8e44c2b997/test/447fd291-3da9-4991-86ca-3ec66dadc90d
- **Status:** ✅ Passed
- **Severity:** LOW
- **Analysis / Findings:** `GET /health/ready` verified PostgreSQL connectivity and returned `200 OK` with dependency status details.
---

### Requirement: Document Lifecycle API
- **Description:** Workspace-scoped document upload intent, upload confirmation, listing, metadata retrieval, and deletion protected by Clerk authentication and owner/member authorization.

#### Test TC004 create document upload intent
- **Test Code:** [TC004_create_document_upload_intent.py](./TC004_create_document_upload_intent.py)
- **Test Error:** `AssertionError: Set OWNER_TOKEN to a valid workspace owner Clerk token.`
- **Test Visualization and Result:** https://www.testsprite.com/dashboard-v3/o/188b5fc3-4ee2-53fe-96f8-16e4e8539d68/projects/mcp/b07fd136-417b-5cd3-a5fe-bf8e44c2b997/test/fef03fe7-06c9-498c-9734-1003bd27b21c
- **Status:** ❌ Failed
- **Severity:** MEDIUM
- **Analysis / Findings:** Blocked before calling the endpoint because `OWNER_TOKEN` (a live Clerk JWT with an active `org_id` and `org:admin` role) was not supplied in the test runner environment. Unauthenticated/mocked route behavior is covered separately in `tests/documents.test.ts`.
---

#### Test TC005 complete document upload
- **Test Code:** [TC005_complete_document_upload.py](./TC005_complete_document_upload.py)
- **Test Error:** `RuntimeError: Set OWNER_TOKEN to a valid owner Clerk JWT.`
- **Test Visualization and Result:** https://www.testsprite.com/dashboard-v3/o/188b5fc3-4ee2-53fe-96f8-16e4e8539d68/projects/mcp/b07fd136-417b-5cd3-a5fe-bf8e44c2b997/test/c782fdc6-2c28-4856-908a-ded058cea608
- **Status:** ❌ Failed
- **Severity:** MEDIUM
- **Analysis / Findings:** Blocked before calling the endpoint due to missing `OWNER_TOKEN` Clerk JWT. Additionally, local Redis was offline (`ECONNREFUSED 127.0.0.1:6379`), which would prevent BullMQ enqueueing during live completion.
---

#### Test TC006 list workspace documents
- **Test Code:** [TC006_list_workspace_documents.py](./TC006_list_workspace_documents.py)
- **Test Error:** `AssertionError: Set VALID_TOKEN to a valid Clerk token with an active organization`
- **Test Visualization and Result:** https://www.testsprite.com/dashboard-v3/o/188b5fc3-4ee2-53fe-96f8-16e4e8539d68/projects/mcp/b07fd136-417b-5cd3-a5fe-bf8e44c2b997/test/ba16c379-47c2-46a4-a581-5cc835fdac13
- **Status:** ❌ Failed
- **Severity:** MEDIUM
- **Analysis / Findings:** Blocked before calling the endpoint because `VALID_TOKEN` (live Clerk JWT with `org_id`) was not configured for the TestSprite test runner.
---

#### Test TC007 get workspace document metadata
- **Test Code:** [TC007_get_workspace_document_metadata.py](./TC007_get_workspace_document_metadata.py)
- **Test Error:** `AssertionError: Set OWNER_TOKEN to a valid owner token for the workspace.`
- **Test Visualization and Result:** https://www.testsprite.com/dashboard-v3/o/188b5fc3-4ee2-53fe-96f8-16e4e8539d68/projects/mcp/b07fd136-417b-5cd3-a5fe-bf8e44c2b997/test/a49fcdcb-3c40-4336-8de0-eaeede3332c2
- **Status:** ❌ Failed
- **Severity:** MEDIUM
- **Analysis / Findings:** Blocked before calling the endpoint due to missing `OWNER_TOKEN` Clerk JWT.
---

#### Test TC008 delete workspace document
- **Test Code:** [TC008_delete_workspace_document.py](./TC008_delete_workspace_document.py)
- **Test Error:** `AssertionError: Set OWNER_TOKEN to a valid workspace owner token`
- **Test Visualization and Result:** https://www.testsprite.com/dashboard-v3/o/188b5fc3-4ee2-53fe-96f8-16e4e8539d68/projects/mcp/b07fd136-417b-5cd3-a5fe-bf8e44c2b997/test/5318b37d-d6d0-49af-9ea0-8df5a6d1d34e
- **Status:** ❌ Failed
- **Severity:** MEDIUM
- **Analysis / Findings:** Blocked before calling the endpoint due to missing `OWNER_TOKEN` Clerk JWT.
---

## 3️⃣ Coverage & Matching Metrics

- **37.50%** of tests passed (3 of 8)

| Requirement | Total Tests | ✅ Passed | ❌ Failed |
| --- | --- | --- | --- |
| Health Check API | 3 | 3 | 0 |
| Document Lifecycle API | 5 | 0 | 5 |

---

## 4️⃣ Key Gaps / Risks
> 37.50% of tests passed (all 3 health/readiness endpoints passed against the live server and PostgreSQL).
> Gaps / Risks:
> 1. **Missing live Clerk JWTs (`OWNER_TOKEN` / `VALID_TOKEN`) in TestSprite runner:** All 5 Document Lifecycle tests failed at pre-flight assertions because no live Clerk session tokens were provided to authenticate against `/api/v1/documents/*`.
> 2. **Local Redis offline:** During server startup, Redis (`127.0.0.1:6379`) was not running, so `POST /api/v1/documents/:documentId/complete` cannot enqueue BullMQ ingestion jobs in this environment unless Redis is started (`docker compose up -d redis`).
