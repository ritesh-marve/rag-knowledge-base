import { z } from 'zod';

export const GoldenCaseCategorySchema = z.enum([
    'answerable',
    'exact-term',
    'multi-step',
    'unanswerable',
]);

export const GoldenCaseSchema = z
    .object({
        id: z.string().min(1),
        workspaceFixture: z.string().min(1),
        question: z.string().min(1),
        expectedDocument: z.string().min(1).nullable(),
        expectedFacts: z.array(z.string().min(1)),
        mustRefuse: z.boolean(),
        category: GoldenCaseCategorySchema.optional(),
    })
    .superRefine((val, ctx) => {
        if (!val.mustRefuse && val.expectedFacts.length === 0) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['expectedFacts'],
                message:
                    'Answerable cases (mustRefuse: false) must specify at least one expectedFact',
            });
        }
    });

export type GoldenCase = z.infer<typeof GoldenCaseSchema>;

export interface EvalThresholds {
    topK: number;
    minRecallAtK: number;
    minCitationCorrectness: number;
    minFactCoverage: number;
    minRefusalPrecision: number;
}

export const DEFAULT_EVAL_THRESHOLDS: EvalThresholds = {
    topK: 6,
    minRecallAtK: 0.85,
    minCitationCorrectness: 1.0,
    minFactCoverage: 0.8,
    minRefusalPrecision: 0.9,
};

export interface EvalCitation {
    chunkId: string;
    documentId: string;
    documentName: string;
    pageNumber: number | null;
    sectionTitle: string | null;
}

export interface CaseEvalResult {
    id: string;
    workspaceFixture: string;
    category: string;
    question: string;
    mustRefuse: boolean;
    refused: boolean;
    expectedDocument: string | null;
    retrievedChunkIds: string[];
    retrievedDocuments: string[];
    citations: EvalCitation[];
    answer: string;
    expectedFacts: string[];
    matchedFacts: string[];
    missingFacts: string[];
    retrievalRecallHit: boolean | null;
    citationCorrect: boolean;
    factCoverage: number | null;
    refusalOutcome: 'tp' | 'tn' | 'fp' | 'fn';
    retrievalLatencyMs: number;
    totalLatencyMs: number;
    model: string | null;
    inputTokens: number;
    outputTokens: number;
    embeddingTokens: number;
}

export interface EvalSummaryMetrics {
    totalCases: number;
    answerableCases: number;
    unanswerableCases: number;
    topK: number;
    recallAtK: number;
    citationCorrectness: number;
    factCoverage: number;
    refusalPrecision: number;
    refusalRecall: number;
    meanRetrievalLatencyMs: number;
    meanTotalLatencyMs: number;
    p95TotalLatencyMs: number;
    totalInputTokens: number;
    totalOutputTokens: number;
    totalEmbeddingTokens: number;
    passed: boolean;
    failures: string[];
}

export interface EvalReport {
    runId: string;
    mode: 'offline' | 'live';
    createdAt: string;
    thresholds: EvalThresholds;
    summary: EvalSummaryMetrics;
    cases: CaseEvalResult[];
}
