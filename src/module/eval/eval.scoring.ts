import {
    DEFAULT_EVAL_THRESHOLDS,
    GoldenCaseSchema,
    type CaseEvalResult,
    type EvalCitation,
    type EvalSummaryMetrics,
    type EvalThresholds,
    type GoldenCase,
} from './eval.types.js';
import type { RetrievedChunk } from '../retrieval/retrieval.types.js';

function normalizeText(value: string): string {
    return value.replace(/\s+/g, ' ').trim().toLowerCase();
}

export function parseGoldenDataset(jsonlContent: string): GoldenCase[] {
    const lines = jsonlContent
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0 && !line.startsWith('#'));

    const cases: GoldenCase[] = [];
    const seenIds = new Set<string>();

    for (const [index, line] of lines.entries()) {
        let parsed: unknown;
        try {
            parsed = JSON.parse(line);
        } catch (err) {
            throw new Error(
                `Invalid JSON on golden dataset line ${index + 1}: ${(err as Error).message}`,
            );
        }

        const validated = GoldenCaseSchema.parse(parsed);
        if (seenIds.has(validated.id)) {
            throw new Error(`Duplicate golden case id: ${validated.id}`);
        }
        seenIds.add(validated.id);
        cases.push(validated);
    }

    return cases;
}

export function scoreRetrievalRecall(
    retrievedDocuments: string[],
    expectedDocument: string | null,
    k: number,
): boolean | null {
    if (!expectedDocument) {
        return null;
    }

    const expected = normalizeText(expectedDocument);
    return retrievedDocuments
        .slice(0, k)
        .some((doc) => normalizeText(doc) === expected);
}

export function scoreCitationCorrectness(
    citations: EvalCitation[],
    retrievedChunks: RetrievedChunk[],
    expectedDocument: string | null,
    mustRefuse: boolean,
): boolean {
    if (mustRefuse) {
        return citations.length === 0;
    }

    if (citations.length === 0) {
        return false;
    }

    const retrievedChunkIds = new Set(retrievedChunks.map((c) => c.chunkId));
    const allFromRetrieved = citations.every((c) =>
        retrievedChunkIds.has(c.chunkId),
    );
    if (!allFromRetrieved) {
        return false;
    }

    if (!expectedDocument) {
        return true;
    }

    const expected = normalizeText(expectedDocument);
    return citations.some((c) => normalizeText(c.documentName) === expected);
}

export function scoreRequiredFacts(
    answer: string,
    expectedFacts: string[],
    mustRefuse: boolean,
): { matchedFacts: string[]; missingFacts: string[]; coverage: number | null } {
    if (mustRefuse || expectedFacts.length === 0) {
        return { matchedFacts: [], missingFacts: [], coverage: null };
    }

    const normalizedAnswer = normalizeText(answer);
    const matchedFacts: string[] = [];
    const missingFacts: string[] = [];

    for (const fact of expectedFacts) {
        if (normalizedAnswer.includes(normalizeText(fact))) {
            matchedFacts.push(fact);
        } else {
            missingFacts.push(fact);
        }
    }

    return {
        matchedFacts,
        missingFacts,
        coverage: matchedFacts.length / expectedFacts.length,
    };
}

export function scoreRefusal(
    refused: boolean,
    mustRefuse: boolean,
): 'tp' | 'tn' | 'fp' | 'fn' {
    if (mustRefuse && refused) return 'tp';
    if (!mustRefuse && !refused) return 'tn';
    if (!mustRefuse && refused) return 'fp';
    return 'fn';
}

function percentile95(values: number[]): number {
    if (values.length === 0) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const idx = Math.min(
        sorted.length - 1,
        Math.ceil(sorted.length * 0.95) - 1,
    );
    return sorted[idx] ?? 0;
}

export function aggregateEvalMetrics(
    results: CaseEvalResult[],
    thresholds: EvalThresholds = DEFAULT_EVAL_THRESHOLDS,
): EvalSummaryMetrics {
    const answerable = results.filter((r) => !r.mustRefuse);
    const unanswerable = results.filter((r) => r.mustRefuse);

    const recallResults = answerable.filter(
        (r) => r.retrievalRecallHit !== null,
    );
    const recallAtK =
        recallResults.length > 0
            ? recallResults.filter((r) => r.retrievalRecallHit).length /
              recallResults.length
            : 1;

    const citationCorrectness =
        results.length > 0
            ? results.filter((r) => r.citationCorrect).length / results.length
            : 1;

    const factResults = answerable.filter((r) => r.factCoverage !== null);
    const factCoverage =
        factResults.length > 0
            ? factResults.reduce((sum, r) => sum + (r.factCoverage ?? 0), 0) /
              factResults.length
            : 1;

    const tp = results.filter((r) => r.refusalOutcome === 'tp').length;
    const fp = results.filter((r) => r.refusalOutcome === 'fp').length;
    const fn = results.filter((r) => r.refusalOutcome === 'fn').length;

    const refusalPrecision = tp + fp > 0 ? tp / (tp + fp) : unanswerable.length === 0 ? 1 : 0;
    const refusalRecall = tp + fn > 0 ? tp / (tp + fn) : 1;

    const meanRetrievalLatencyMs =
        results.length > 0
            ? Math.round(
                  results.reduce((s, r) => s + r.retrievalLatencyMs, 0) /
                      results.length,
              )
            : 0;
    const totalLatencies = results.map((r) => r.totalLatencyMs);
    const meanTotalLatencyMs =
        results.length > 0
            ? Math.round(
                  totalLatencies.reduce((s, v) => s + v, 0) / results.length,
              )
            : 0;
    const p95TotalLatencyMs = Math.round(percentile95(totalLatencies));

    const totalInputTokens = results.reduce((s, r) => s + r.inputTokens, 0);
    const totalOutputTokens = results.reduce((s, r) => s + r.outputTokens, 0);
    const totalEmbeddingTokens = results.reduce(
        (s, r) => s + r.embeddingTokens,
        0,
    );

    const failures: string[] = [];
    if (recallAtK < thresholds.minRecallAtK) {
        failures.push(
            `Recall@${thresholds.topK} ${recallAtK.toFixed(3)} < target ${thresholds.minRecallAtK.toFixed(2)}`,
        );
    }
    if (citationCorrectness < thresholds.minCitationCorrectness) {
        failures.push(
            `Citation correctness ${citationCorrectness.toFixed(3)} < target ${thresholds.minCitationCorrectness.toFixed(2)}`,
        );
    }
    if (factCoverage < thresholds.minFactCoverage) {
        failures.push(
            `Required-fact coverage ${factCoverage.toFixed(3)} < target ${thresholds.minFactCoverage.toFixed(2)}`,
        );
    }
    if (refusalPrecision < thresholds.minRefusalPrecision) {
        failures.push(
            `Refusal precision ${refusalPrecision.toFixed(3)} < target ${thresholds.minRefusalPrecision.toFixed(2)}`,
        );
    }

    return {
        totalCases: results.length,
        answerableCases: answerable.length,
        unanswerableCases: unanswerable.length,
        topK: thresholds.topK,
        recallAtK,
        citationCorrectness,
        factCoverage,
        refusalPrecision,
        refusalRecall,
        meanRetrievalLatencyMs,
        meanTotalLatencyMs,
        p95TotalLatencyMs,
        totalInputTokens,
        totalOutputTokens,
        totalEmbeddingTokens,
        passed: failures.length === 0,
        failures,
    };
}
