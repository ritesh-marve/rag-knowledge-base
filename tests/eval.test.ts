import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatEvalMarkdown } from '../src/module/eval/eval.report.js';
import {
    aggregateEvalMetrics,
    parseGoldenDataset,
    scoreCitationCorrectness,
    scoreRefusal,
    scoreRequiredFacts,
    scoreRetrievalRecall,
} from '../src/module/eval/eval.scoring.js';
import {
    inferFixtureContentType,
    loadFixtureDocuments,
    runEvaluation,
} from '../src/module/eval/eval.service.js';
import {
    DEFAULT_EVAL_THRESHOLDS,
    type GoldenCase,
} from '../src/module/eval/eval.types.js';
import type { RetrievedChunk } from '../src/module/retrieval/retrieval.types.js';
import type { EvalServiceDeps } from '../src/module/eval/eval.service.js';

const GOLDEN_PATH = path.resolve(process.cwd(), 'eval', 'golden.jsonl');
const FIXTURES_ROOT = path.resolve(process.cwd(), 'eval', 'fixtures');

function createDeterministicThresholdDeps(cases: GoldenCase[]): EvalServiceDeps {
    const byQuestion = new Map(cases.map((testCase) => [testCase.question, testCase]));

    return {
        mode: 'offline',
        resolveWorkspaceId: async (workspaceFixture) => workspaceFixture,
        retrieve: async (_workspaceId, question) => {
            const testCase = byQuestion.get(question);
            if (!testCase || testCase.mustRefuse || !testCase.expectedDocument) {
                return {
                    result: { chunks: [], hasSufficientEvidence: false },
                    embeddingTokens: 0,
                };
            }

            const chunk = makeChunk({
                chunkId: `mock-${testCase.id}`,
                documentId: `mock-${testCase.expectedDocument}`,
                documentName: testCase.expectedDocument,
                content: testCase.expectedFacts.join('. '),
            });

            return {
                result: { chunks: [chunk], hasSufficientEvidence: true },
                embeddingTokens: 0,
            };
        },
        getAnswerProvider: () => ({
            async *streamAnswer(input) {
                const firstChunk = input.chunks[0];
                yield {
                    type: 'delta' as const,
                    text: `${firstChunk?.content ?? ''} [S1]`,
                };
                yield {
                    type: 'done' as const,
                    model: 'deterministic-test-provider',
                    inputTokens: 0,
                    outputTokens: 0,
                };
            },
        }),
    };
}

function makeChunk(overrides: Partial<RetrievedChunk> = {}): RetrievedChunk {
    return {
        chunkId: 'chunk-1',
        documentId: 'doc-1',
        documentName: 'refund-policy.md',
        chunkIndex: 0,
        content: 'Refunds are allowed within 30 days with proof of purchase.',
        pageNumber: null,
        sectionTitle: 'Eligibility',
        vectorScore: 0.9,
        ftsScore: 0.5,
        score: 0.8,
        ...overrides,
    };
}

describe('golden dataset & fixture integrity', () => {
    it('parses eval/golden.jsonl and verifies all fixture files exist', async () => {
        const raw = await readFile(GOLDEN_PATH, 'utf-8');
        const cases = parseGoldenDataset(raw);

        expect(cases.length).toBeGreaterThanOrEqual(10);
        expect(cases.some((c) => !c.mustRefuse)).toBe(true);
        expect(cases.some((c) => c.mustRefuse)).toBe(true);

        for (const testCase of cases) {
            if (testCase.expectedDocument) {
                const fixturePath = path.join(
                    FIXTURES_ROOT,
                    testCase.workspaceFixture,
                    testCase.expectedDocument,
                );
                await expect(access(fixturePath)).resolves.toBeUndefined();
            }
        }

        const fixtures = await loadFixtureDocuments(
            path.join(FIXTURES_ROOT, 'acme-hr'),
        );
        expect(new Set(fixtures.map((fixture) => fixture.contentType))).toEqual(
            new Set(['application/pdf', 'text/markdown', 'text/plain']),
        );
    });
});

describe('eval scoring functions', () => {
    it('maps supported fixture extensions (.pdf, .md, .txt) to content types', () => {
        expect(inferFixtureContentType('policy.pdf')).toBe('application/pdf');
        expect(inferFixtureContentType('policy.md')).toBe('text/markdown');
        expect(inferFixtureContentType('notes.txt')).toBe('text/plain');
        expect(inferFixtureContentType('image.png')).toBeNull();
    });
    it('scores retrieval recall@K', () => {
        expect(
            scoreRetrievalRecall(
                ['remote-work-policy.md', 'refund-policy.md'],
                'refund-policy.md',
                2,
            ),
        ).toBe(true);
        expect(
            scoreRetrievalRecall(
                ['remote-work-policy.md', 'incident-response.md'],
                'refund-policy.md',
                2,
            ),
        ).toBe(false);
        expect(scoreRetrievalRecall(['any.md'], null, 6)).toBeNull();
    });

    it('scores citation correctness for answerable and refusal cases', () => {
        const chunk = makeChunk();
        expect(
            scoreCitationCorrectness(
                [
                    {
                        chunkId: 'chunk-1',
                        documentId: 'doc-1',
                        documentName: 'refund-policy.md',
                        pageNumber: null,
                        sectionTitle: 'Eligibility',
                    },
                ],
                [chunk],
                'refund-policy.md',
                false,
            ),
        ).toBe(true);

        expect(
            scoreCitationCorrectness([], [chunk], 'refund-policy.md', false),
        ).toBe(false);
        expect(scoreCitationCorrectness([], [], null, true)).toBe(true);
        expect(
            scoreCitationCorrectness(
                [
                    {
                        chunkId: 'chunk-1',
                        documentId: 'doc-1',
                        documentName: 'refund-policy.md',
                        pageNumber: null,
                        sectionTitle: null,
                    },
                ],
                [chunk],
                null,
                true,
            ),
        ).toBe(false);
    });

    it('scores required-fact coverage case-insensitively', () => {
        const res = scoreRequiredFacts(
            'You have 30 DAYS to submit PROOF OF PURCHASE.',
            ['30 days', 'proof of purchase', 'VP Finance'],
            false,
        );
        expect(res.matchedFacts).toEqual(['30 days', 'proof of purchase']);
        expect(res.missingFacts).toEqual(['VP Finance']);
        expect(res.coverage).toBeCloseTo(2 / 3);
    });

    it('classifies refusal outcomes and flags threshold failures', () => {
        expect(scoreRefusal(true, true)).toBe('tp');
        expect(scoreRefusal(false, false)).toBe('tn');
        expect(scoreRefusal(true, false)).toBe('fp');
        expect(scoreRefusal(false, true)).toBe('fn');

        const summary = aggregateEvalMetrics(
            [
                {
                    id: 'c1',
                    workspaceFixture: 'acme-hr',
                    category: 'answerable',
                    question: 'Q',
                    mustRefuse: false,
                    refused: false,
                    expectedDocument: 'refund-policy.md',
                    retrievedChunkIds: [],
                    retrievedDocuments: [],
                    citations: [],
                    answer: 'A',
                    expectedFacts: ['30 days'],
                    matchedFacts: [],
                    missingFacts: ['30 days'],
                    retrievalRecallHit: false,
                    citationCorrect: false,
                    factCoverage: 0,
                    refusalOutcome: 'tn',
                    retrievalLatencyMs: 5,
                    totalLatencyMs: 10,
                    model: null,
                    inputTokens: 0,
                    outputTokens: 0,
                    embeddingTokens: 0,
                },
            ],
            DEFAULT_EVAL_THRESHOLDS,
        );

        expect(summary.passed).toBe(false);
        expect(summary.failures.length).toBeGreaterThanOrEqual(3);
    });
});

describe('offline golden evaluation suite', () => {
    it('meets the strict evaluator gate with deterministic mocked dependencies', async () => {
        const raw = await readFile(GOLDEN_PATH, 'utf-8');
        const cases = parseGoldenDataset(raw);
        const deps = createDeterministicThresholdDeps(cases);

        const report = await runEvaluation(cases, deps);

        expect(report.summary.recallAtK).toBeGreaterThanOrEqual(
            DEFAULT_EVAL_THRESHOLDS.minRecallAtK,
        );
        expect(report.summary.citationCorrectness).toBe(
            DEFAULT_EVAL_THRESHOLDS.minCitationCorrectness,
        );
        expect(report.summary.factCoverage).toBeGreaterThanOrEqual(
            DEFAULT_EVAL_THRESHOLDS.minFactCoverage,
        );
        expect(report.summary.refusalPrecision).toBeGreaterThanOrEqual(
            DEFAULT_EVAL_THRESHOLDS.minRefusalPrecision,
        );
        expect(report.summary.passed).toBe(true);

        const markdown = formatEvalMarkdown(report);
        expect(markdown).toContain('# RAG Evaluation Report');
        expect(markdown).toContain('Retrieval Recall@6');
    });
});
