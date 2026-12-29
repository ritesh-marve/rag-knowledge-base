# RAG Evaluation Plan

## Purpose

RAG quality is a system property. A fluent answer is not enough: the system must retrieve the right evidence, avoid unsupported claims, and remain within latency/cost budgets.

## Golden dataset

Store a small, versioned JSONL dataset in the repository. Each case contains:

```json
{
  "id": "refund-policy-001",
  "workspaceFixture": "acme-hr",
  "question": "How long do I have to request a refund?",
  "expectedDocument": "refund-policy.pdf",
  "expectedFacts": ["30 days", "proof of purchase"],
  "mustRefuse": false
}
```

Include answerable questions, exact-term questions, multi-step questions, and unanswerable questions that must refuse.

## Metrics

| Metric | Meaning | Initial target |
| --- | --- | --- |
| Retrieval Recall@K | Expected document/chunk appears among top K retrieved results | at least 0.85 on the small golden set |
| Citation correctness | Returned citation belongs to the evidence used for the answer | 1.00 for deterministic checks |
| Required-fact coverage | Expected facts appear in an answerable response | at least 0.80 initially |
| Refusal precision | Unanswerable cases are correctly refused | at least 0.90 initially |
| Latency | Retrieval and end-to-end answer timings | recorded, then budgeted from real measurements |
| Cost | Prompt, completion, and embedding tokens/cost | recorded per evaluation run |

Targets are baseline learning thresholds, not claims of universal production quality.

## TypeScript evaluation runner

The runner will:

1. Seed an isolated test workspace with fixture documents (`.md`, `.txt`, `.pdf`).
2. Call an internal non-streaming evaluation service method (`runEvaluation` / `evaluateCase`).
3. Capture retrieved chunk IDs, citations, answer, refusal flag, latency, model, and token usage.
4. Run deterministic assertions for expected document, citations, expected facts, and refusal cases.
5. Write a timestamped JSON and Markdown report under an ignored `evaluation-reports/` directory.

Ordinary CI runs deterministic unit/integration tests with mocked/offline providers (`npm test` / `npm run eval`). A manually triggered, budgeted evaluation workflow (`npm run eval:live`) calls the real configured AI provider (OpenAI or Gemini); it should not expose API keys in pull requests from forks.

## Regression policy

Any decrease in retrieval recall, citation correctness, required-fact coverage, or refusal precision must be investigated before changing the baseline. A change to chunking, embedding model, prompt, rank weighting, or threshold requires an evaluation comparison report.

